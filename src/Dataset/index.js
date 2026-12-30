import React, { useEffect, useState } from "react";
import { Row, Spin, Tabs } from "antd";
import { ArrowRightOutlined, CheckCircleFilled } from "@ant-design/icons";
import { useParams, useSearchParams } from "react-router-dom";
import Layout from "../Layout/Layout";
import DataBrowser from "../Review/DataBrowser";
import withContext from "../Components/hoc/withContext";
import About from "./About";
import Downloads from "./Downloads";
import Fingerprint, { getColor } from "./Fingerprint";
import { useGbifDataset, useOverview } from "./hooks";
import { asArray, formatDate, getName, getOrcid, getPeople, getProject, isPresent } from "./metadata";
import "./Dataset.css";

const MAX_AUTHORS = 8;
const number = new Intl.NumberFormat("en-GB");
const compact = new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 });
const formatCount = (count) => count >= 1000000 ? compact.format(count).toUpperCase() : number.format(count);

const Authors = ({ creators, onShowAll }) => {
  // "and 1 more" would take as much room as the name
  const shown = creators.length > MAX_AUTHORS + 1 ? MAX_AUTHORS : creators.length;
  return <div className="dp-authors">
    {creators.slice(0, shown).map((creator, i) => <span key={i}>
      {getName(creator)}
      {getOrcid(creator) && <a href={`https://orcid.org/${getOrcid(creator)}`} target="_blank" rel="noreferrer"><img src="/images/orcid_16x16.png" alt={`ORCID of ${getName(creator)}`} /></a>}
    </span>)}
    {creators.length > shown && <a href="#people" onClick={event => { event.preventDefault(); onShowAll(); }}>and {creators.length - shown} more</a>}
  </div>;
};

/** The link to the dataset at GBIF.org, with what makes it worth a visit */
const GbifCard = ({ datasetKey, gbif }) => <div className="dp-gbif">
  <div className="dp-gbif-title"><CheckCircleFilled /> Published on GBIF.org</div>
  {gbif?.doi && <a className="dp-doi" href={`https://doi.org/${gbif.doi}`} target="_blank" rel="noreferrer"><span>DOI</span><span>{gbif.doi}</span></a>}
  {gbif?.occurrences > 0 && <div className="dp-gbif-count"><b>{number.format(gbif.occurrences)}</b> occurrence records</div>}
  {gbif?.citations > 0 && <div>
    <a href={`https://www.gbif.org/resource/search?contentType=literature&gbifDatasetKey=${datasetKey}`} target="_blank" rel="noreferrer">
      Cited in {number.format(gbif.citations)} {gbif.citations === 1 ? "publication" : "publications"}
    </a>
  </div>}
  <a className="dp-gbif-button" href={`https://www.gbif.org/dataset/${datasetKey}`} target="_blank" rel="noreferrer">View on GBIF.org <ArrowRightOutlined /></a>
</div>;

const Dataset = ({ dataset, license: licenses }) => {
  const { key } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  // A link to a sample opens the data
  const [tab, setTab] = useState(searchParams.has("eventID") ? "data" : "about");
  // Changes when a sample is chosen outside the data browser, to open it with that sample
  const [opened, setOpened] = useState(0);

  const loaded = dataset?.id === key ? dataset : null;
  // This is a key in the production registry of GBIF, whichever environment the MDT itself is in
  const prodKey = loaded?.publishing?.gbifProdDatasetKey;
  const gbifDataset = useGbifDataset(prodKey);
  const overview = useOverview(loaded);
  const isPublished = !!prodKey && !gbifDataset?.deleted;
  const gbif = isPublished ? gbifDataset : null;
  const title = loaded?.metadata?.title;

  useEffect(() => {
    if (!title) {
      return;
    }
    const previous = document.title;
    document.title = title;
    return () => { document.title = previous };
  }, [title]);

  if (!loaded) {
    return <Layout><Row justify="center" style={{ padding: "120px 0" }}><Spin size="large" /></Row></Layout>;
  }

  const { metadata, summary, publishing } = loaded;
  const project = getProject(metadata);
  const { composition, period } = overview;
  const creators = asArray(metadata?.creator).filter(getName);
  const genes = overview.genes?.length ? overview.genes : asArray(loaded.mapping?.defaultValues?.target_gene);
  const years = period && [...new Set([period.from, period.to].map(date => date.slice(0, 4)))].join("–");
  const license = licenses?.[metadata?.license];
  const stats = [
    ["Samples", summary?.sampleCount],
    ["OTUs / ASVs", summary?.taxonCount],
    ["Sequence reads", composition?.totalReads]
  ].filter(([, value]) => value > 0);
  const facts = [
    ["Marker gene", genes.length > 0 && genes.length < 4 ? genes.map(gene => `${gene}`.replaceAll("_", " ")).join(", ") : null],
    ["Collected", years]
  ].filter(([, value]) => value);

  const openSample = (sample) => {
    if (sample) {
      setSearchParams({ eventID: sample });
      setOpened(count => count + 1);
    }
    setTab("data");
  };

  const showPeople = () => {
    setTab("about");
    // when the tab is shown
    setTimeout(() => document.getElementById("people")?.scrollIntoView({ behavior: "smooth" }));
  };

  return <Layout>
    <div className="dp">
      <header className="dp-hero">
        <div className="dp-hero-top">
          <div className="dp-hero-text">
            <div className="dp-eyebrow">
              <span>Metabarcoding dataset</span>
              {gbif?.created && <span>Published {formatDate(gbif.created)}</span>}
            </div>
            <h1>{title || "Untitled dataset"}</h1>
            {creators.length > 0 && <Authors creators={creators} onShowAll={showPeople} />}
            <div className="dp-hero-meta">
              {gbif?.publisher && <span>Published by <a href={`https://www.gbif.org/publisher/${gbif.publisherKey}`} target="_blank" rel="noreferrer">{gbif.publisher}</a></span>}
              {isPresent(metadata?.license) && <a className="dp-license" href={license?.url} target="_blank" rel="noreferrer">{metadata.license}</a>}
              {!prodKey && publishing?.gbifUatDatasetKey && <a href={`https://www.gbif-test.org/dataset/${publishing.gbifUatDatasetKey}`} target="_blank" rel="noreferrer">View on GBIF TEST</a>}
            </div>
          </div>
          {isPublished && <GbifCard datasetKey={prodKey} gbif={gbif} />}
        </div>
        <dl className="dp-stats">
          {stats.map(([label, value]) => <div key={label}><dt>{label}</dt><dd title={number.format(value)}>{formatCount(value)}</dd></div>)}
          {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
        {composition && composition.samples.length > 1 && <>
          <div className="dp-legend">
            <span className="dp-legend-title">Fingerprint of {number.format(composition.samples.length)} samples, by {composition.rank}</span>
            {composition.taxa.map(({ name, average }, i) => average > 0 && <span key={name}><i style={{ background: getColor(name, i, true) }} />{name}</span>)}
          </div>
          <Fingerprint composition={composition} onSelect={openSample} />
        </>}
      </header>
      <Tabs
        className="dp-tabs"
        activeKey={tab}
        onChange={setTab}
        items={[
          {
            key: "about",
            label: "About",
            children: <About dataset={loaded} project={project} people={getPeople(metadata, project)} overview={overview} gbif={gbif} license={license} onSelectSample={openSample} />
          },
          {
            key: "data",
            label: "Explore the data",
            children: <div className="dp-card"><DataBrowser key={opened} /></div>
          },
          {
            key: "downloads",
            label: "Downloads",
            children: <Downloads dataset={loaded} />
          }
        ]}
      />
    </div>
  </Layout>;
};

const mapContextToProps = ({ dataset, license }) => ({ dataset, license });

export default withContext(mapContextToProps)(Dataset);
