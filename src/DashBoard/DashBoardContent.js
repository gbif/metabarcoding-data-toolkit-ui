import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Row, Col, Typography, Alert, Divider, Tabs } from 'antd';
import axios from 'axios';
import config from '../config';
import withContext from '../Components/hoc/withContext';
import TaxonomyBarplot, { NOT_CLASSIFIED } from '../Review/TaxonomyBarplot';
import LeafletMap from '../Review/Map';
import AssertionFilter from './AssertionFilter';
import ReadCountFilter from './ReadCountFilter';
import EventDateFilter from './EventDateFilter';
import FilterSqlPreview from './FilterSqlPreview';
import ExploreSunburst from './ExploreSunburst';

const { Title, Text } = Typography;

// Every rank the dashboard can chart, most general first. Which of them a dataset actually
// has varies - the identification table is written from the user's own taxon columns
// (converters/dwcdp.js), so a dataset determined only to family and genus has no kingdom
// column at all and naming one in the SQL is a DuckDB binder error, not an empty column.
const ALL_RANKS = ['kingdom', 'phylum', 'class', 'order', 'family', 'genus'];

// class and order are SQL keywords in DuckDB and have to stay quoted
const quoteRank = (rank) => (rank === 'class' || rank === 'order') ? `"${rank}"` : rank;

// DwC-DP moved from natural keys to surrogate keys, renaming the columns this SQL selects and
// joins on. Packages generated before that migration are still on disk - and still published -
// so the dashboard has to read both shapes. The generation is reported by
// /explore/resources as dwcdpVersion (see backend util/dwcdpVersion.js).
//
// Selected key columns are aliased back to the legacy names, so everything downstream of the
// query - the row handlers, the geojson builder, selectedSample - keeps working unchanged
// whichever generation it is reading.
const LEGACY_COLUMNS = {
    naEvent: 'na.eventID',                    // nucleotide-analysis -> event
    naSequence: 'na.nucleotideSequenceID',    // nucleotide-analysis -> nucleotide-sequence
    iSequence: 'i.nucleotideSequenceID',      // identification      -> nucleotide-sequence
    naTotalReads: 'na.totalReadCount',
    evKey: 'ev.eventID',                      // the event table's own key
    eventKey: 'eventID',                      // unqualified, for SELECT ... FROM "event"
    eaEvent: 'eventID',                       // unqualified, for the ea{i} alias
};

const CURRENT_COLUMNS = {
    naEvent: 'na.event_fk',
    naSequence: 'na.nucleotideSequence_fk',
    iSequence: 'i.nucleotideSequence_fk',
    naTotalReads: 'na.processedTotalReadCount',
    evKey: 'ev.event_pk',
    eventKey: 'event_pk',
    eaEvent: 'event_fk',
};

// Anything that is not explicitly the current generation is read as legacy: a package we cannot
// identify is far more likely to be an old one than a future one, and the legacy queries are
// the ones that have always worked.
export const columnsFor = (dwcdpVersion) =>
    dwcdpVersion === '1.0-DEV' ? CURRENT_COLUMNS : LEGACY_COLUMNS;

// ─── Data helpers ─────────────────────────────────────────────────────────────

// The queries return 'Unknown' when there is no value
const getTaxon = (row, rank) => !row[rank] || row[rank] === 'Unknown' ? NOT_CLASSIFIED : row[rank];

const buildTaxonomyDataMap = (aggRows, ranks) => {
    const map = Object.fromEntries(ranks.map(r => [r, {}]));
    for (const row of aggRows) {
        const asvCount = Number(row.asvCount) || 0;
        const readCount = Number(row.readCount) || 0;
        for (const rank of ranks) {
            const taxon = getTaxon(row, rank);
            if (!map[rank][taxon]) map[rank][taxon] = { value: 0, readCount: 0 };
            map[rank][taxon].value += asvCount;
            map[rank][taxon].readCount += readCount;
        }
    }
    return map;
};

const buildTaxonomyBySampleMap = (perEventRows, ranks) => {
    const map = {};
    for (const row of perEventRows) {
        const { eventID } = row;
        const asvCount = Number(row.asvCount) || 0;
        const readCount = Number(row.readCount) || 0;
        if (!map[eventID]) map[eventID] = Object.fromEntries(ranks.map(r => [r, {}]));
        for (const rank of ranks) {
            const taxon = getTaxon(row, rank);
            if (!map[eventID][rank][taxon]) map[eventID][rank][taxon] = { value: 0, readCount: 0 };
            map[eventID][rank][taxon].value += asvCount;
            map[eventID][rank][taxon].readCount += readCount;
        }
    }
    return map;
};

const buildGeoJson = (rows) => ({
    type: 'FeatureCollection',
    metadata: { errors: [] },
    features: rows.map(r => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [r.decimalLongitude, r.decimalLatitude] },
        properties: { id: r.eventID }
    }))
});

// ─── SQL builders ─────────────────────────────────────────────────────────────

/**
 * Shared WHERE clause for all taxonomy queries.
 *
 * assertionFilters  – array of { assertionType, isNumeric, values, range }
 * readCountFilter   – { minAbsolute: int|null, minRelative: fraction|null }
 *
 * Assertion filters become correlated EXISTS subqueries (event-level).
 * Read count filters become direct conditions on nucleotide-analysis rows (ASV-level).
 */
const buildWhereClause = (assertionFilters, readCountFilter = {}, dateFilter = {}, c = LEGACY_COLUMNS) => {
    const clauses = [];

    // ── Assertion (event-level) filters ───────────────────────────────────────
    const activeAssertions = assertionFilters.filter(f =>
        f.assertionType && (f.isNumeric ? f.range !== null : f.values.length > 0)
    );
    activeAssertions.forEach((f, i) => {
        const escapedType = f.assertionType.replace(/'/g, "''");
        const valueClause = f.isNumeric
            ? `TRY_CAST(ea${i}.assertionValue AS DOUBLE) BETWEEN ${f.range[0]} AND ${f.range[1]}`
            : `ea${i}.assertionValue IN (${f.values.map(v => `'${v.replace(/'/g, "''")}'`).join(', ')})`;
        clauses.push(
            `EXISTS (\n  SELECT 1 FROM "event-assertion" ea${i}\n` +
            `  WHERE ea${i}.${c.eaEvent} = ${c.naEvent}\n` +
            `    AND ea${i}.assertionType = '${escapedType}'\n` +
            `    AND ${valueClause}\n)`
        );
    });

    // ── Date (event-level) filters ────────────────────────────────────────────
    if (dateFilter.years?.length > 0 || dateFilter.months?.length > 0) {
        const dateClauses = [];
        if (dateFilter.years?.length > 0) {
            dateClauses.push(
                `EXTRACT(YEAR FROM TRY_CAST(ev.eventDate AS DATE))::INTEGER IN (${dateFilter.years.join(', ')})`
            );
        }
        if (dateFilter.months?.length > 0) {
            dateClauses.push(
                `EXTRACT(MONTH FROM TRY_CAST(ev.eventDate AS DATE))::INTEGER IN (${dateFilter.months.join(', ')})`
            );
        }
        clauses.push(
            `EXISTS (\n  SELECT 1 FROM "event" ev\n` +
            `  WHERE ${c.evKey} = ${c.naEvent}\n` +
            `    AND ${dateClauses.join('\n    AND ')}\n)`
        );
    }

    // ── Read count (ASV-level) filters ────────────────────────────────────────
    if (readCountFilter.minAbsolute != null) {
        clauses.push(`CAST(na.readCount AS INTEGER) >= ${readCountFilter.minAbsolute}`);
    }
    if (readCountFilter.minRelative != null) {
        clauses.push(
            `CAST(na.readCount AS DOUBLE) / NULLIF(CAST(${c.naTotalReads} AS DOUBLE), 0)` +
            ` >= ${readCountFilter.minRelative}`
        );
    }

    return clauses.length > 0 ? `WHERE ${clauses.join('\nAND ')}` : '';
};

// Only the ranks the dataset actually carries may be named - see ALL_RANKS above
const rankSelectList = (ranks) =>
    ranks.map(r => `  COALESCE(i.${quoteRank(r)}, 'Unknown') AS ${quoteRank(r)},`).join('\n');

const rankGroupList = (ranks) => ranks.map(r => `i.${quoteRank(r)}`).join(', ');

const buildAggregateSql = (assertionFilters, readCountFilter, dateFilter, ranks = ALL_RANKS, c = LEGACY_COLUMNS) => {
    const where = buildWhereClause(assertionFilters, readCountFilter, dateFilter, c);
    return `
SELECT
${rankSelectList(ranks)}
  COUNT(DISTINCT ${c.naSequence}) AS asvCount,
  SUM(CAST(na.readCount AS INTEGER))      AS readCount
FROM "nucleotide-analysis" na
JOIN "identification" i ON ${c.naSequence} = ${c.iSequence}
${where}
GROUP BY ${rankGroupList(ranks)}
ORDER BY asvCount DESC`.trim();
};

const buildEventIdsSql = (assertionFilters, readCountFilter, dateFilter, c = LEGACY_COLUMNS) => {
    const where = buildWhereClause(assertionFilters, readCountFilter, dateFilter, c);
    // aliased so the caller keeps reading r.eventID whichever generation this is
    return `
SELECT DISTINCT ${c.naEvent} AS eventID
FROM "nucleotide-analysis" na
${where}`.trim();
};

const BARPLOT_EVENT_LIMIT = 200;

const buildPerEventSql = (assertionFilters, readCountFilter, dateFilter, ranks = ALL_RANKS, c = LEGACY_COLUMNS) => {
    const where = buildWhereClause(assertionFilters, readCountFilter, dateFilter, c);
    return `
WITH top_events AS (
  SELECT ${c.naEvent} AS eventID
  FROM "nucleotide-analysis" na
  ${where}
  GROUP BY ${c.naEvent}
  ORDER BY COUNT(*) DESC
  LIMIT ${BARPLOT_EVENT_LIMIT}
)
SELECT
  ${c.naEvent} AS eventID,
${rankSelectList(ranks)}
  COUNT(*)                               AS asvCount,
  SUM(CAST(na.readCount AS INTEGER))     AS readCount
FROM "nucleotide-analysis" na
JOIN "identification" i ON ${c.naSequence} = ${c.iSequence}
JOIN top_events te ON ${c.naEvent} = te.eventID
${where}
GROUP BY ${c.naEvent}, ${rankGroupList(ranks)}
ORDER BY ${c.naEvent}`.trim();
};

const EMPTY_RC_FILTER = { minAbsolute: null, minRelative: null };
const EMPTY_DATE_FILTER = { years: [], months: [] };

const hasActiveReadCountFilter = (rcf) =>
    rcf.minAbsolute != null || rcf.minRelative != null;

const hasActiveDateFilter = (df) =>
    df.years?.length > 0 || df.months?.length > 0;

// ─── Component ────────────────────────────────────────────────────────────────

const DashBoardContent = ({ dataset }) => {
    const [loading, setLoading] = useState(false);
    const [aggRows, setAggRows] = useState([]);
    const [perEventRows, setPerEventRows] = useState([]);
    const [availableResources, setAvailableResources] = useState(null); // null = not yet loaded
    const [assertionTypes, setAssertionTypes] = useState([]);
    const [filters, setFilters] = useState([]);
    const [readCountFilter, setReadCountFilter] = useState(EMPTY_RC_FILTER);
    const [dateFilter, setDateFilter] = useState(EMPTY_DATE_FILTER);
    const [taxonomyDataMap, setTaxonomyDataMap] = useState(null);
    const [taxonomyBySampleDataMap, setTaxonomyBySampleDataMap] = useState(null);
    const [selectedSample, setSelectedSample] = useState(null);
    const [sampleRows, setSampleRows] = useState([]);
    const [error, setError] = useState(null);
    const [eventCount, setEventCount] = useState(null);
    const [availableRanks, setAvailableRanks] = useState(null); // null = not yet loaded
    // Which DwC-DP generation this dataset's package was written against. Reported by
    // /explore/resources; until it arrives the legacy columns are assumed, which is the shape
    // every package on disk before the migration has.
    const [dwcdpVersion, setDwcdpVersion] = useState(null);

    // Map state
    const [allGeoJson, setAllGeoJson] = useState(null);
    const [filteredEventIds, setFilteredEventIds] = useState(null);

    const datasetId = dataset?.id;
    const hasDataPackage = dataset?.filesAvailable?.some(f => f.fileName === 'dwc-dp.parquet.zip') ?? false;

    // Refs so async effects always read the latest values without becoming deps
    const perEventRowsRef = useRef([]);
    useEffect(() => { perEventRowsRef.current = perEventRows; }, [perEventRows]);

    const readCountFilterRef = useRef(EMPTY_RC_FILTER);
    useEffect(() => { readCountFilterRef.current = readCountFilter; }, [readCountFilter]);

    const filtersRef = useRef([]);
    useEffect(() => { filtersRef.current = filters; }, [filters]);

    const dateFilterRef = useRef(EMPTY_DATE_FILTER);
    useEffect(() => { dateFilterRef.current = dateFilter; }, [dateFilter]);

    // written by loadAvailableRanks before the first query runs, so the filter handlers and
    // the selected-event effect can read it without waiting on a state update
    const availableRanksRef = useRef(ALL_RANKS);

    // read by the filter handlers and the selected-event effect without becoming a dependency
    const columnsRef = useRef(LEGACY_COLUMNS);

    // ── Derive map filter function ────────────────────────────────────────────
    const geoJsonFilter = useMemo(() => {
        if (!filteredEventIds) return null;
        return (feature) => filteredEventIds.has(feature.properties.id);
    }, [filteredEventIds]);

    // ── Fetch all event coordinates (once per dataset) ────────────────────────
    const loadGeoJson = useCallback(async () => {
        if (!datasetId) return;
        try {
            const sql =
                `SELECT ${columnsRef.current.eventKey} AS eventID, decimalLatitude, decimalLongitude\n` +
                `FROM "event"\n` +
                `WHERE decimalLatitude IS NOT NULL\n` +
                `  AND decimalLongitude IS NOT NULL`;
            const res = await axios.post(
                `${config.backend}/dataset/${datasetId}/explore/query`,
                { sql }
            );
            setAllGeoJson(buildGeoJson(res.data.rows));
        } catch (e) {
            console.log(e);
        }
    }, [datasetId]);

    // ── Fetch which parquet resources exist for this dataset ─────────────────
    const loadAvailableResources = useCallback(async () => {
        if (!datasetId) return new Set();
        try {
            const res = await axios.get(
                `${config.backend}/dataset/${datasetId}/explore/resources`
            );
            const resources = new Set(res.data.resources);
            setAvailableResources(resources);
            // the column names the SQL below must use depend on this
            columnsRef.current = columnsFor(res.data.dwcdpVersion);
            setDwcdpVersion(res.data.dwcdpVersion ?? null);
            return resources;
        } catch (e) {
            console.log(e);
            setAvailableResources(new Set());
            return new Set();
        }
    }, [datasetId]);

    // ── Fetch which taxon ranks the identification table actually has ────────
    // datapackage.json lists only the columns that were written (converters/dwcdp.js filters
    // the schema fields by the headers it wrote), so it is an accurate description of the
    // parquet rather than of the DwC-DP standard.
    const loadAvailableRanks = useCallback(async () => {
        if (!datasetId) return ALL_RANKS;
        try {
            const res = await axios.get(
                `${config.backend}/dataset/${datasetId}/explore/schema`
            );
            const identification = (res.data || []).find(r => r.name === 'identification');
            const fields = new Set((identification?.fields || []).map(f => f.name));
            const ranks = ALL_RANKS.filter(r => fields.has(r));
            availableRanksRef.current = ranks;
            setAvailableRanks(ranks);
            return ranks;
        } catch (e) {
            console.log(e);
            // the schema and the query endpoint read the same datapackage.json, so if this
            // failed the queries will fail too and report their own error
            availableRanksRef.current = ALL_RANKS;
            setAvailableRanks(ALL_RANKS);
            return ALL_RANKS;
        }
    }, [datasetId]);

    // ── Fetch distinct assertion types for the filter dropdowns ──────────────
    const loadAssertionTypes = useCallback(async () => {
        if (!datasetId) return;
        try {
            const sql =
                `SELECT DISTINCT assertionType\n` +
                `FROM "event-assertion"\n` +
                `WHERE assertionType IS NOT NULL\n` +
                `ORDER BY assertionType`;
            const res = await axios.post(
                `${config.backend}/dataset/${datasetId}/explore/query`,
                { sql }
            );
            setAssertionTypes(res.data.rows.map(r => r.assertionType));
        } catch (e) {
            console.log(e);
        }
    }, [datasetId]);

    // ── Run the three taxonomy queries in parallel ────────────────────────────
    const runTaxonomyQuery = useCallback(async (
        assertionFilters,
        rcFilter = EMPTY_RC_FILTER,
        dfFilter = EMPTY_DATE_FILTER,
    ) => {
        if (!datasetId) return;
        const ranks = availableRanksRef.current;
        const cols = columnsRef.current;
        // nothing to group by - the taxonomy charts have no rank to draw, and the SQL would
        // be invalid rather than merely empty
        if (ranks.length === 0) {
            setTaxonomyDataMap(null);
            setTaxonomyBySampleDataMap(null);
            setAggRows([]);
            setPerEventRows([]);
            return;
        }
        setLoading(true);
        setError(null);
        try {
            const post = (sql, opts = {}) =>
                axios.post(`${config.backend}/dataset/${datasetId}/explore/query`, { sql, ...opts });

            const [aggRes, eventIdsRes, perEventRes] = await Promise.all([
                post(buildAggregateSql(assertionFilters, rcFilter, dfFilter, ranks, cols)),
                post(buildEventIdsSql(assertionFilters, rcFilter, dfFilter, cols)),
                post(buildPerEventSql(assertionFilters, rcFilter, dfFilter, ranks, cols), { maxRows: 50000 }),
            ]);

            const aggData = aggRes.data.rows;
            const eventIds = eventIdsRes.data.rows.map(r => r.eventID);
            const perEventData = perEventRes.data.rows;

            if (aggData.length === 0) {
                setTaxonomyDataMap(null);
                setTaxonomyBySampleDataMap(null);
                setAggRows([]);
                setPerEventRows([]);
                setEventCount(0);
                setFilteredEventIds(new Set());
            } else {
                setTaxonomyDataMap(buildTaxonomyDataMap(aggData, ranks));
                setTaxonomyBySampleDataMap(buildTaxonomyBySampleMap(perEventData, ranks));
                setAggRows(aggData);
                setPerEventRows(perEventData);

                const matchedIds = new Set(eventIds);
                setEventCount(matchedIds.size);

                const hasActiveFilter =
                    assertionFilters.some(f =>
                        f.assertionType && (f.isNumeric ? f.range !== null : f.values.length > 0)
                    ) || hasActiveReadCountFilter(rcFilter) || hasActiveDateFilter(dfFilter);

                setFilteredEventIds(hasActiveFilter ? matchedIds : null);
            }
        } catch (e) {
            console.log(e);
            setError(e?.response?.data?.error || 'Failed to load taxonomy data');
        } finally {
            setLoading(false);
        }
    }, [datasetId]);

    // ── Bootstrap on dataset change ──────────────────────────────────────────
    useEffect(() => {
        if (!datasetId || !hasDataPackage) return;
        setReadCountFilter(EMPTY_RC_FILTER);
        setDateFilter(EMPTY_DATE_FILTER);
        setFilters([]);
        setAvailableResources(null);
        setAvailableRanks(null);
        // Nothing that builds SQL may start before both of these have answered:
        //  - loadAvailableResources reports the schema generation, which decides the column
        //    names (event_pk vs eventID, and so on)
        //  - loadAvailableRanks reports which taxon ranks the dataset actually carries
        // Either one missing produces a binder error rather than an empty result. The geojson
        // query counts too - it selects the event table's key column, which the migration
        // renamed, and firing it unawaited is what silently emptied the map.
        Promise.all([loadAvailableResources(), loadAvailableRanks()]).then(([resources]) => {
            if (resources.has('event-assertion')) loadAssertionTypes();
            loadGeoJson();
            runTaxonomyQuery([], EMPTY_RC_FILTER, EMPTY_DATE_FILTER);
        });
    }, [datasetId]); // eslint-disable-line react-hooks/exhaustive-deps

    // ── Handle filter changes ────────────────────────────────────────────────
    const handleFiltersChange = (newFilters) => {
        setFilters(newFilters);
        runTaxonomyQuery(newFilters, readCountFilter, dateFilter);
    };

    const handleReadCountFilterChange = (newRcFilter) => {
        setReadCountFilter(newRcFilter);
        runTaxonomyQuery(filters, newRcFilter, dateFilter);
    };

    const handleDateFilterChange = (newDfFilter) => {
        setDateFilter(newDfFilter);
        runTaxonomyQuery(filters, readCountFilter, newDfFilter);
    };

    const previewSql = useMemo(() => {
        const ranks = availableRanks ?? ALL_RANKS;
        const cols = columnsFor(dwcdpVersion);
        if (ranks.length === 0) {
            return [{ label: 'Matched event IDs', sql: buildEventIdsSql(filters, readCountFilter, dateFilter, cols) }];
        }
        return [
            { label: 'Aggregated taxonomy',                sql: buildAggregateSql(filters, readCountFilter, dateFilter, ranks, cols) },
            { label: 'Matched event IDs',                  sql: buildEventIdsSql(filters, readCountFilter, dateFilter, cols) },
            { label: `Per-event taxonomy (top ${BARPLOT_EVENT_LIMIT})`, sql: buildPerEventSql(filters, readCountFilter, dateFilter, ranks, cols) },
        ];
    }, [filters, readCountFilter, dateFilter, availableRanks, dwcdpVersion]);

    // ── Load taxonomy for the selected event ─────────────────────────────────
    useEffect(() => {
        if (!selectedSample || !datasetId) {
            setSampleRows([]);
            return;
        }

        // Cache hit: event is already in the top-N barplot data
        const cached = perEventRowsRef.current.filter(r => r.eventID === selectedSample);
        if (cached.length > 0) {
            setSampleRows(cached);
            return;
        }

        // On-demand fetch for events outside the top N (e.g. clicked on map)
        let cancelled = false;
        const escaped = selectedSample.replace(/'/g, "''");

        const c = columnsRef.current;
        const baseWhere = buildWhereClause(filtersRef.current, readCountFilterRef.current, dateFilterRef.current, c);
        const eventCondition = `${c.naEvent} = '${escaped}'`;
        const fullWhere = baseWhere ? `${baseWhere}\nAND ${eventCondition}` : `WHERE ${eventCondition}`;

        const ranks = availableRanksRef.current;
        if (ranks.length === 0) {
            setSampleRows([]);
            return;
        }
        const sql = `
SELECT
  ${c.naEvent} AS eventID,
${rankSelectList(ranks)}
  COUNT(*)                               AS asvCount,
  SUM(CAST(na.readCount AS INTEGER))     AS readCount
FROM "nucleotide-analysis" na
JOIN "identification" i ON ${c.naSequence} = ${c.iSequence}
${fullWhere}
GROUP BY ${c.naEvent}, ${rankGroupList(ranks)}`.trim();

        axios.post(`${config.backend}/dataset/${datasetId}/explore/query`, { sql })
            .then(res => { if (!cancelled) setSampleRows(res.data.rows); })
            .catch(() => { if (!cancelled) setSampleRows([]); });

        return () => { cancelled = true; };
    }, [selectedSample, datasetId, perEventRows]); // eslint-disable-line react-hooks/exhaustive-deps

    // ─────────────────────────────────────────────────────────────────────────
    if (!hasDataPackage) {
        return (
            <Alert
                type="info"
                message="No Darwin Core Data Package available"
                description="This dataset does not yet have a generated data package (dwc-dp.parquet.zip). Complete the processing workflow first to enable data exploration."
                style={{ marginTop: 16 }}
            />
        );
    }

    return (
        <div>
            {availableResources?.has('event-assertion') && (
                <AssertionFilter
                    datasetId={datasetId}
                    assertionTypes={assertionTypes}
                    filters={filters}
                    onFiltersChange={handleFiltersChange}
                />
            )}
            <ReadCountFilter
                key={datasetId}
                datasetId={datasetId}
                onFilterChange={handleReadCountFilterChange}
            />
            <EventDateFilter
                key={`date-${datasetId}`}
                datasetId={datasetId}
                onFilterChange={handleDateFilterChange}
            />

            <FilterSqlPreview queries={previewSql} datasetId={datasetId} />

            {error && (
                <Alert type="error" message={error} style={{ marginBottom: 16 }} />
            )}

            {/* ── Split view: barplot (left) + map (right) ──────────────────── */}
            {(taxonomyDataMap || loading) && (
                <>
                    {eventCount !== null && !loading && (
                        <Text type="secondary" style={{ display: 'block', marginBottom: 4 }}>
                            {eventCount} event{eventCount !== 1 ? 's' : ''} match the current filters
                            {eventCount > BARPLOT_EVENT_LIMIT && (
                                <Text type="secondary">
                                    {' '}— barplot shows top {BARPLOT_EVENT_LIMIT} by ASV count
                                </Text>
                            )}
                        </Text>
                    )}
                    <Row gutter={16} align="top">
                        <Col xs={24} xl={14}>
                            <Tabs
                                size="small"
                                items={[
                                    {
                                        key: 'barplot',
                                        label: 'Per event',
                                        children: (
                                            <TaxonomyBarplot
                                                taxonomyDataMap={taxonomyDataMap}
                                                taxonomyBySampleDataMap={taxonomyBySampleDataMap}
                                                taxonomyLoading={loading}
                                                onSampleClick={setSelectedSample}
                                                selectedSample={selectedSample}
                                                ranks={availableRanks}
                                            />
                                        ),
                                    },
                                    {
                                        key: 'composition',
                                        label: 'Composition',
                                        children: (
                                            <ExploreSunburst rows={aggRows} eventCount={eventCount} ranks={availableRanks ?? ALL_RANKS} />
                                        ),
                                    },
                                ]}
                            />
                        </Col>
                        <Col xs={24} xl={10}>
                            {allGeoJson && (
                                <LeafletMap
                                    geoJson={allGeoJson}
                                    geoJsonFilter={geoJsonFilter}
                                    onFeatureClick={setSelectedSample}
                                    selectedSample={selectedSample}
                                />
                            )}
                        </Col>
                    </Row>
                </>
            )}

            {availableRanks?.length === 0 && (
                <Alert
                    type="info"
                    message="No taxonomic ranks to chart"
                    description="The identifications in this data package carry no kingdom, phylum, class, order, family or genus, so the taxonomy charts cannot be drawn. The map and the filters still work."
                    style={{ marginTop: 8 }}
                />
            )}

            {availableRanks?.length !== 0 && !taxonomyDataMap && !loading && !error && (
                <Alert
                    type="info"
                    message="No data matches the current filters"
                    style={{ marginTop: 8 }}
                />
            )}

            {/* ── Sunburst for selected event ───────────────────────────────── */}
            {selectedSample && sampleRows.length > 0 && (
                <>
                    <Divider />
                    <Row gutter={24}>
                        <Col xs={24} md={10}>
                            <ExploreSunburst
                                rows={sampleRows}
                                selectedSample={selectedSample}
                                ranks={availableRanks ?? ALL_RANKS}
                            />
                        </Col>
                        <Col xs={24} md={14} style={{ paddingTop: 8 }}>
                            <Title level={5}>{selectedSample}</Title>
                            <Text type="secondary">
                                Click a segment in the sunburst to drill down.
                                Click another bar or map marker to change the selected event.
                            </Text>
                        </Col>
                    </Row>
                </>
            )}
        </div>
    );
};

const mapContextToProps = ({ dataset }) => ({ dataset });
export default withContext(mapContextToProps)(DashBoardContent);
