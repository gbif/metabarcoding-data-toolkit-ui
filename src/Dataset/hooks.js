import { useEffect, useState } from "react";
import axios from "axios";
import config from "../config";

const GBIF_API = "https://api.gbif.org/v1";

// Not axios, so the login of the user can never be sent along to another service
const getFromGbif = async (path) => {
  const res = await fetch(`${GBIF_API}${path}`);
  if (!res.ok) {
    throw new Error(`${res.status} from ${path}`);
  }
  return res.json();
};

/**
 * What GBIF.org knows about a published dataset. Each part is left out if it cannot be fetched, as
 * the page is just as useful without it.
 */
export const useGbifDataset = (key) => {
  const [gbif, setGbif] = useState(null);
  useEffect(() => {
    let current = true;
    setGbif(null);
    if (key) {
      const load = (path, read) => getFromGbif(path)
        .then(async data => {
          const values = await read(data);
          if (current) {
            setGbif(previous => ({ ...previous, ...values }));
          }
        })
        .catch(error => console.log(error));
      load(`/dataset/${key}`, async ({ doi, created, deleted, citation, publishingOrganizationKey }) => {
        const publisher = await getFromGbif(`/organization/${publishingOrganizationKey}`).catch(() => null);
        return { doi, created, deleted, citation: citation?.text, publisher: publisher?.title, publisherKey: publishingOrganizationKey };
      });
      load(`/occurrence/search?datasetKey=${key}&limit=0`, ({ count }) => ({ occurrences: count }));
      load(`/literature/search?gbifDatasetKey=${key}&limit=0`, ({ count }) => ({ citations: count }));
    }
    return () => { current = false };
  }, [key]);
  return gbif;
};

const RANKS = ["class", "order", "family", "genus", "phylum"];
const PLURALS = { class: "classes", order: "orders", family: "families", genus: "genera", phylum: "phyla" };
const SHOWN_TAXA = 7;

/** A rank with enough taxa to tell the samples apart, or else the one with most of them */
const chooseRank = (topTaxa) => {
  const count = rank => topTaxa[rank]?.length || 0;
  const best = RANKS.find(rank => count(rank) > 5) || [...RANKS].sort((a, b) => count(b) - count(a))[0];
  return count(best) > 0 ? best : null;
};

const getPeriod = (dates) => {
  const days = dates.filter(date => date !== null && `${date}`.trim() !== "")
    // an interval is written as two dates with a slash between them
    .flatMap(date => `${date}`.split("/"))
    .map(date => date.trim().match(/^\d{4}(-\d{2}(-\d{2})?)?(?=$|[T ])/)?.[0]);
  if (days.length === 0 || days.some(day => !day)) {
    return null;
  }
  days.sort();
  return { from: days[0], to: days.at(-1) };
};

/** The composition of the samples, with the taxa that make up most of them on average */
const getComposition = ({ taxa, other, notClassified }, ids, rank) => {
  const add = (rows) => ids.map((_, i) => rows.reduce((sum, row) => sum + row[i], 0));
  const nothing = ids.map(() => 0);
  const reads = add([...taxa.map(({ values }) => values), other || nothing, notClassified || nothing]);
  const samples = ids.map((_, i) => i).filter(i => reads[i] > 0);
  // shares, so a sample with many reads does not count for more than the others
  const toShares = (name, values) => {
    const shares = samples.map(i => values[i] / reads[i]);
    return { name, values: shares, average: shares.reduce((sum, share) => sum + share, 0) / Math.max(1, samples.length) };
  };
  const byAverage = taxa.map(taxon => ({ taxon, ...toShares(taxon.name, taxon.values) })).sort((a, b) => b.average - a.average);
  return {
    rank,
    ranks: PLURALS[rank],
    samples: samples.map(i => `${ids[i]}`),
    totalReads: reads.reduce((sum, count) => sum + count, 0),
    taxa: [
      ...byAverage.slice(0, SHOWN_TAXA).map(({ name, values, average }) => ({ name, values, average })),
      toShares("Other taxa", add([...byAverage.slice(SHOWN_TAXA).map(({ taxon }) => taxon.values), other || nothing])),
      toShares("Not classified", notClassified || nothing)
    ]
  };
};

/** What the data itself says about the dataset: where, when and what */
export const useOverview = (dataset) => {
  const [overview, setOverview] = useState({});
  const key = dataset?.id;
  useEffect(() => {
    let current = true;
    setOverview({});
    if (!key || !dataset.filesAvailable?.some(({ format }) => format === "BIOM 2.1")) {
      return;
    }
    const get = (path, params) => axios.get(`${config.backend}/dataset/${key}/data/${path}`, { params }).then(res => res.data);
    const load = (promise) => promise
      .then(values => current && setOverview(previous => ({ ...previous, ...values })))
      .catch(error => console.log(error));
    const hasColumn = term => !!dataset.mapping?.samples?.[term] || dataset.sampleHeaders?.includes(term);

    load(get("geojson").then(geoJson => ({ geoJson })));
    load(Promise.all([get("sample/metadata/id"), get("taxonomy/top").then(async topTaxa => {
      const rank = chooseRank(topTaxa);
      return rank && { rank, table: await get("taxonomy/barplot", { rank, measure: "reads" }) };
    })]).then(([ids, result]) => ({ composition: result && getComposition(result.table, ids, result.rank) })));
    if (hasColumn("eventDate")) {
      load(get("sample/metadata/eventDate").then(dates => ({ period: getPeriod(dates) })));
    }
    if (hasColumn("target_gene")) {
      load(get("sample/metadata/target_gene").then(genes => ({ genes: [...new Set(genes.filter(Boolean))] })));
    }
    return () => { current = false };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return overview;
};
