
import React, { useState, useEffect, useMemo, useRef } from "react";
import { Button, Col, Empty, Flex, Row, Select, Spin, Typography } from "antd";
import axios from "axios";
import Highcharts from "highcharts";
import config from "../config";

import HC_exporting from "highcharts/modules/exporting";
import HighchartsReact from "highcharts-react-official";
import { numberFormatter } from "../Util/formatters";
import { escapeHtml } from "../Util/html";
import { byName, isBlank } from "./fields";

const { Text } = Typography;
HC_exporting(Highcharts);

const configOptions = [
    { byAbundance: true, stacking: 'percent', label: 'Relative read abundance' },
    { byAbundance: true, stacking: 'normal', label: 'Absolute read abundance' },
    { byAbundance: false, stacking: 'percent', label: 'Relative OTU/ASV abundance' },
    { byAbundance: false, stacking: 'normal', label: 'Absolute OTU/ASV abundance' }];

const OTHER_TAXA = 'Other taxa';
// The key for OTUs without a value at a rank, in the data given to the chart
export const NOT_CLASSIFIED = 'Not classified';
// There are only 10 colors, for the top 10 taxa
const GREYS = { [OTHER_TAXA]: '#bfbfbf', [NOT_CLASSIFIED]: '#e6e6e6' };

// Kingdom is deliberately absent: it is offered by neither the review nor the dashboard view
const DEFAULT_RANKS = ['phylum', 'class', 'order', 'family', 'genus'];

// With more samples than this there is no room for a bar each, so each bar is the average of some neighbours
const MAX_SINGLE_BARS = 500;
const AVERAGED_BARS = 300;

const formatDecimals = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 1 });

const sum = (values) => values.reduce((acc, value) => acc + value, 0);

/** The data of the review page, which the backend has added up. Samples without reads are left out. */
const getTableFromResponse = ({ taxa, other, notClassified }, sampleIds) => {
    const rows = [
        ...taxa,
        ...(other ? [{ name: OTHER_TAXA, values: other }] : []),
        ...(notClassified ? [{ name: NOT_CLASSIFIED, values: notClassified }] : [])
    ];
    const withReads = sampleIds.map((_, i) => i).filter(i => rows.some(({ values }) => values[i] > 0));
    return {
        samples: withReads.map(i => `${sampleIds[i]}`),
        // where the samples are in the metadata
        indexes: withReads,
        taxa: rows.map(({ name, values }) => ({ name, values: withReads.map(i => values[i]) }))
    };
};

/** The data of the dashboard */
const getTableFromMaps = (taxonomyDataMap, taxonomyBySampleDataMap, rank, byAbundance) => {
    const samples = Object.keys(taxonomyBySampleDataMap);
    const dataMap = taxonomyDataMap[rank];
    if (!dataMap) {
        return { samples, taxa: [] };
    }
    const measure = byAbundance ? 'readCount' : 'value';
    const sortedTaxa = Object.keys(dataMap).filter(key => key !== NOT_CLASSIFIED).sort((a, b) => dataMap[b][measure] - dataMap[a][measure]);
    const topTaxa = sortedTaxa.slice(0, 10);
    const notOther = new Set([...topTaxa, NOT_CLASSIFIED]);
    const names = [
        ...topTaxa,
        ...(sortedTaxa.length > topTaxa.length ? [OTHER_TAXA] : []),
        ...(dataMap[NOT_CLASSIFIED] ? [NOT_CLASSIFIED] : [])
    ];
    return {
        samples,
        taxa: names.map(name => ({
            name,
            values: samples.map(id => {
                const sample = taxonomyBySampleDataMap[id][rank] || {};
                return name === OTHER_TAXA
                    ? sum(Object.keys(sample).filter(key => !notOther.has(key)).map(key => sample[key][measure]))
                    : sample[name]?.[measure] || 0;
            })
        }))
    };
};

/** The samples of the table with these positions */
const selectSamples = ({ samples, indexes, taxa }, positions) => ({
    samples: positions.map(i => samples[i]),
    indexes: positions.map(i => indexes[i]),
    taxa: taxa.map(({ name, values }) => ({ name, values: positions.map(i => values[i]) }))
});

/** One bar for each group of samples, given by their positions in the table */
const getAverages = ({ samples, taxa }, groups, relative) => {
    // The average of the shares, so a sample with many reads does not count for more than the others
    const totals = relative && samples.map((_, i) => sum(taxa.map(({ values }) => values[i])));
    return taxa.map(({ name, values }) => ({
        name,
        data: groups.map(positions => sum(positions.map(i => relative ? 100 * values[i] / totals[i] : values[i])) / positions.length)
    }));
};

/**
 * The bars for the samples from start up to end. bars has the first and last sample of each, which
 * are the same when size, the number of samples in a bar, is 1.
 */
const getBars = (table, start, end, relative) => {
    const count = end - start;
    const size = count > MAX_SINGLE_BARS ? Math.ceil(count / AVERAGED_BARS) : 1;
    const bars = Array.from({ length: Math.ceil(count / size) }, (_, i) => ({
        first: start + i * size,
        last: Math.min(start + (i + 1) * size, end) - 1
    }));
    return {
        size,
        bars,
        series: size === 1
            ? table.taxa.map(({ name, values }) => ({ name, data: values.slice(start, end) }))
            : getAverages(table, bars.map(({ first, last }) => Array.from({ length: last - first + 1 }, (_, i) => first + i)), relative)
    };
};

/** The name and the positions in the table of each group. Samples without a value are in none. */
const getGroups = ({ indexes }, values) => {
    const groups = new Map();
    indexes.forEach((index, position) => {
        if (isBlank(values[index])) {
            return;
        }
        const name = `${values[index]}`;
        if (!groups.has(name)) {
            groups.set(name, []);
        }
        groups.get(name).push(position);
    });
    return [...groups].map(([name, positions]) => ({ name, positions })).sort((a, b) => byName(a.name, b.name));
};

/**
 * The review page gives a datasetKey and the sampleIds, and the data is fetched for one rank at a time.
 * It can also give the metadata fields from getFields, to group the samples by.
 * The dashboard gives the data itself, in taxonomyDataMap and taxonomyBySampleDataMap.
 */
const TaxonomyBarplot = ({ datasetKey, sampleIds, fields, onSampleClick, selectedSample, taxonomyDataMap, taxonomyBySampleDataMap, taxonomyLoading, ranks }) => {
    // A dataset determined only to family and genus has no data for the higher ranks, so the
    // caller may restrict the selector to what it actually holds. Defaults to the full list,
    // which is what the review page passes.
    const rankOptions = (ranks?.length ? DEFAULT_RANKS.filter(r => ranks.includes(r)) : DEFAULT_RANKS);
    const [rank, setRank] = useState(rankOptions.includes('class') ? 'class' : rankOptions[rankOptions.length - 1])
    const [chartConfig, setChartConfig] = useState(configOptions[0])
    const { byAbundance, stacking } = chartConfig;
    const relative = stacking === 'percent';
    const [response, setResponse] = useState(null);
    const [fetching, setFetching] = useState(false);
    const [failed, setFailed] = useState(false);
    // The samples zoomed in on, from the first up to the second, or null for all
    const [range, setRange] = useState(null);
    // The metadata field with the groups, and the name of the group that is opened to see its samples
    const [groupBy, setGroupBy] = useState(null);
    const [openGroup, setOpenGroup] = useState(null);
    const chartRef = useRef()
    const hoverPoint = useRef(null);
    // Highcharts keeps the first handlers it gets, so they look up the current ones here
    const handlers = useRef({});

    const rankOptionsKey = rankOptions.join(',');
    useEffect(() => {
        if (!rankOptions.includes(rank)) {
            setRank(rankOptions.includes('class') ? 'class' : rankOptions[rankOptions.length - 1])
        }
    }, [rankOptionsKey]) // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        setResponse(null);
        setGroupBy(null);
        setOpenGroup(null);
    }, [datasetKey])

    useEffect(() => {
        if (!datasetKey) {
            return;
        }
        let current = true;
        setFetching(true);
        setFailed(false);
        axios.get(`${config.backend}/dataset/${datasetKey}/data/taxonomy/barplot`, { params: { rank, measure: byAbundance ? 'reads' : 'otus' } })
            .then(res => current && setResponse(res.data))
            .catch(error => {
                console.log(error);
                if (current) {
                    setFailed(true);
                }
            })
            .finally(() => current && setFetching(false));
        return () => { current = false };
    }, [datasetKey, rank, byAbundance])

    const allSamples = useMemo(() => {
        if (datasetKey) {
            return response && sampleIds ? getTableFromResponse(response, sampleIds) : null;
        }
        return taxonomyDataMap && taxonomyBySampleDataMap ? getTableFromMaps(taxonomyDataMap, taxonomyBySampleDataMap, rank, byAbundance) : null;
    }, [datasetKey, response, sampleIds, taxonomyDataMap, taxonomyBySampleDataMap, rank, byAbundance])

    const groupFields = Object.keys(fields || {}).filter(field => fields[field].type === 'groups');
    const groupValues = groupBy && fields?.[groupBy]?.values;
    const groups = useMemo(() => allSamples && groupValues ? getGroups(allSamples, groupValues) : null, [allSamples, groupValues])
    const opened = groups?.find(({ name }) => name === openGroup);
    const table = useMemo(() => opened ? selectSamples(allSamples, opened.positions) : allSamples, [allSamples, opened])
    // One bar for each group, instead of the samples
    const grouped = !!groups && !opened;

    const samplesKey = table?.samples.join('\n');
    useEffect(() => {
        setRange(null);
    }, [samplesKey])

    const sampleCount = table?.samples.length || 0;
    const start = range && range[0] < sampleCount ? range[0] : 0;
    const end = range ? Math.min(range[1], sampleCount) : sampleCount;
    const chart = useMemo(() => {
        if (!table) {
            return null;
        }
        return grouped
            ? { bars: groups, series: getAverages(table, groups.map(({ positions }) => positions), relative) }
            : getBars(table, start, end, relative);
    }, [table, grouped, groups, start, end, relative])
    const averaged = grouped || chart?.size > 1;
    const formatAverage = (value) => `${formatDecimals.format(value)}${relative ? '%' : ''} on average`;

    handlers.current = {
        click: (index) => {
            if (grouped) {
                setOpenGroup(chart.bars[index].name);
                return;
            }
            const { first, last } = chart.bars[index];
            if (chart.size > 1) {
                setRange([first, last + 1]);
            } else if (typeof onSampleClick === "function") {
                onSampleClick(table.samples[first]);
            }
        },
        zoom: (min, max) => {
            const first = chart.bars[Math.max(0, Math.round(min))];
            const last = chart.bars[Math.min(chart.bars.length - 1, Math.round(max))];
            if (first && last) {
                setRange([first.first, last.last + 1]);
            }
        },
        tooltip: (point) => {
            const taxon = escapeHtml(point.series.name);
            if (grouped) {
                const { name, positions } = chart.bars[point.index];
                return `<b>${escapeHtml(name)}</b> (${numberFormatter.format(positions.length)} ${positions.length === 1 ? 'sample' : 'samples'})<br/>${taxon}: ${formatAverage(point.y)}`;
            }
            const { first, last } = chart.bars[point.index];
            if (chart.size === 1) {
                return `<b>${escapeHtml(table.samples[first])}</b><br/>${taxon}: ${numberFormatter.format(point.y)}<br/>Total: ${numberFormatter.format(point.stackTotal)}`;
            }
            return `<b>Samples ${numberFormatter.format(first + 1)}–${numberFormatter.format(last + 1)}</b><br/>${taxon}: ${formatAverage(point.y)}`;
        }
    };

    const options = useMemo(() => {
        if (!chart) {
            return null;
        }
        const { size, bars, series } = chart;
        const { colors } = Highcharts.getOptions();
        // The default space between the bars takes up most of the room when there are many, and rounding
        // the bars to whole pixels leaves gaps between some of them
        const spacing = bars.length > 200 ? { groupPadding: 0, pointPadding: 0, crisp: false } : { groupPadding: 0.2, pointPadding: 0.1, crisp: true };
        return {
            chart: {
                type: 'column',
                zoomType: grouped ? undefined : 'x',
                height: 500,
                events: {
                    // Zooming in is showing fewer samples, as the bars may have to be split
                    selection: (e) => {
                        handlers.current.zoom(e.xAxis[0].min, e.xAxis[0].max);
                        return false;
                    }
                }
            },
            title: {
                text: '',
                align: 'center'
            },
            subtitle: {
                text: grouped ? 'Click a group to see its samples' : size > 1 ? 'Click a bar, or drag across some, to zoom in' : 'Click to inspect a sample'
            },
            xAxis: {
                categories: grouped
                    ? bars.map(({ name, positions }) => `${name} (n=${positions.length})`)
                    : bars.map(({ first }) => size > 1 ? numberFormatter.format(first + 1) : table.samples[first]),
                title: { text: grouped ? groupBy : size > 1 ? 'Samples, in the order of the dataset' : null }
            },
            yAxis: {
                min: 0,
                title: {
                    text: `${averaged && !relative ? 'Average ' : ''}${byAbundance ? 'Read count' : 'ASV count'}`
                },
                stackLabels: {
                    enabled: false
                }
            },

            legend: {
                layout: 'vertical',
                align: 'right',
                verticalAlign: 'middle',
                itemMarginTop: 4,
                itemMarginBottom: 0,
                itemStyle: {
                    "width": 80,
                    "fontSize": "8px",
                    "textOverflow": "ellipsis"
                }
            },
            tooltip: {
                formatter() {
                    return handlers.current.tooltip(this.point);
                }
            },
            plotOptions: {
                column: {
                    stacking,
                    borderWidth: 0,
                    ...spacing,
                    // Animating thousands of bars is slow
                    animation: bars.length <= 200,
                    dataLabels: {
                        enabled: false
                    },
                    point: {
                        events: {
                            click() {
                                handlers.current.click(this.index);
                            }
                        }
                    }
                }
            },
            series: series.map(({ name, data }, i) => ({
                name,
                // Always set, as Highcharts keeps the old color when it is left out
                color: GREYS[name] || colors[i % colors.length],
                data
            }))
        };
    }, [chart]) // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        const highchart = chartRef.current?.chart;
        if (!selectedSample || !highchart || !chart) {
            return;
        }
        // The point is gone if the bars have changed
        if (hoverPoint.current?.series) {
            hoverPoint.current.setState()
        }
        const index = table.samples.indexOf(`${selectedSample}`);
        const point = highchart.series[0]?.points?.[chart.bars.findIndex(({ first, last, positions }) => positions ? positions.includes(index) : first <= index && index <= last)];
        hoverPoint.current = point || null;
        if (point) {
            point.setState('hover');
            highchart.tooltip.refresh(point);
        }
    }, [selectedSample, options]) // eslint-disable-line react-hooks/exhaustive-deps

    if (failed) {
        return <Empty style={{ padding: "48px" }} description="The taxonomy data could not be loaded" />;
    }
    if (taxonomyLoading || (datasetKey && !table)) {
        return <Row justify="center" style={{ padding: "48px" }}><Spin size="large" /></Row>;
    }
    if (!sampleCount || (!table.taxa.length && !fetching)) {
        return <Empty style={{ padding: "48px" }} description="The taxonomy chart is not available for this dataset" />;
    }

    const getDescription = () => {
        const count = (n) => `${numberFormatter.format(n)} ${n === 1 ? 'sample' : 'samples'}`;
        if (grouped) {
            const inGroups = sum(groups.map(({ positions }) => positions.length));
            const left = sampleCount - inGroups;
            return `${count(inGroups)} in ${groups.length} ${groups.length === 1 ? 'group' : 'groups'}. Each bar is the average of a group.`
                + (left > 0 ? ` ${count(left)} without a value ${left === 1 ? 'is' : 'are'} left out.` : '');
        }
        if (!range && !opened && !averaged) {
            return null;
        }
        return (range ? `Samples ${numberFormatter.format(start + 1)}–${numberFormatter.format(end)} of ${numberFormatter.format(sampleCount)}` : count(sampleCount))
            + (opened ? ` in ${opened.name}.` : '.')
            + (averaged ? ` Each bar is the average of ${chart.size}.` : '');
    };
    const description = getDescription();

    return (
        <>
            <Row>
            <Col>
                    <Select style={{ marginLeft: '8px', width: "250px" }}  value={chartConfig.label} onChange={val => {
                        const option = configOptions.find(o => o.label === val)
                        if (option) {
                            setChartConfig(option)
                        }
                    }

                    }>
                        {configOptions.map(o => <Select.Option value={o.label} key={o.label}>
                            {o.label}
                        </Select.Option>)}


                    </Select>
                </Col>
                <Col flex="auto"></Col>

                <Col>
                    <Text>Taxon rank:</Text>
                    <Select style={{ marginLeft: '8px', width: "100px" }}   value={rank} onChange={setRank}>
                        {rankOptions.map(r => <Select.Option value={r} key={r}>{r}</Select.Option>)}

                    </Select>
                </Col>
                
                
            </Row>
            {groupFields.length > 0 && <Flex align="center" gap={8} style={{ margin: '8px 0 0 8px', maxWidth: '400px' }}>
                <Text style={{ whiteSpace: 'nowrap' }}>Group by:</Text>
                <Select
                    showSearch
                    allowClear
                    placeholder="No groups"
                    style={{ flex: 1, minWidth: 0 }}
                    value={groupBy}
                    onChange={field => {
                        setGroupBy(field || null);
                        setOpenGroup(null);
                    }}
                    options={groupFields.map(field => ({ value: field, label: field }))}
                />
            </Flex>}
            {description && <Flex align="center" justify="space-between" gap={8} style={{ margin: '8px 0 0 8px', minHeight: '32px' }}>
                <Text type="secondary">{description}</Text>
                {range && <Button onClick={() => setRange(null)}>{opened ? 'Show the whole group' : 'Show all samples'}</Button>}
                {!range && opened && <Button onClick={() => setOpenGroup(null)}>Show all groups</Button>}
            </Flex>}
            <Spin spinning={fetching}>
                {/* A new chart when switching to or from groups, as Highcharts keeps the zoom setting */}
                <HighchartsReact key={grouped ? 'groups' : 'samples'} ref={chartRef} highcharts={Highcharts} options={options} />
            </Spin></>
    );


}

export default TaxonomyBarplot;
