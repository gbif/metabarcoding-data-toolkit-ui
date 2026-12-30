import React from "react";
import { Anchor, Collapse, Tag, Timeline } from "antd";
import { CopyOutlined, MailOutlined } from "@ant-design/icons";
import { Typography } from "antd";
import LeafletMap from "../Review/Map";
import { getColor } from "./Fingerprint";
import { asArray, formatDate, getLabDetails, isPresent, parseFaireDescription } from "./metadata";

const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 1 });

/** Text from the metadata, with the line breaks kept and links that can be clicked */
const Prose = ({ children }) => <div className="dp-prose">
  {`${children}`.split(/(https?:\/\/[^\s<>"]+[^\s<>".,;:)\]])/).map((part, i) => i % 2 === 1
    ? <a key={i} href={part} target="_blank" rel="noreferrer">{part}</a>
    : part)}
</div>;

const Part = ({ title, children }) => isPresent(children) ? <div className="dp-part">
  <h3>{title}</h3>
  <Prose>{children}</Prose>
</div> : null;

const Facts = ({ facts }) => <dl className="dp-facts">
  {facts.filter(([, value]) => value !== null && value !== undefined && value !== "").map(([label, value]) => <React.Fragment key={label}>
    <dt>{label}</dt>
    <dd>{typeof value === "string" ? <Prose>{value}</Prose> : value}</dd>
  </React.Fragment>)}
</dl>;

const Composition = ({ composition }) => {
  const shown = composition.taxa.map((taxon, i) => ({ ...taxon, i })).filter(({ average }) => average > 0);
  const max = Math.max(...shown.map(({ average }) => average));
  return <div className="dp-composition">
    {shown.map(({ name, average, i }) => <React.Fragment key={name}>
      <span>{name}</span>
      <span className="dp-bar"><span style={{ width: `${average / max * 100}%`, background: getColor(name, i, false) }} /></span>
      <span className="dp-number">{percent.format(average)}</span>
    </React.Fragment>)}
  </div>;
};

const Person = ({ name, orcid, agent, roles }) => <li className="dp-person">
  <span className="dp-avatar" aria-hidden="true">{name.split(/\s+/).filter(Boolean).map(word => word[0]).filter((_, i, all) => i === 0 || i === all.length - 1).join("").toUpperCase()}</span>
  <div>
    <b>{name}</b>
    <div className="dp-muted">{roles.join(", ")}</div>
    {isPresent(agent.positionName) && <div>{agent.positionName}</div>}
    {isPresent(agent.organizationName) && agent.organizationName !== name && <div>{agent.organizationName}</div>}
    <div className="dp-person-links">
      {orcid && <a href={`https://orcid.org/${orcid}`} target="_blank" rel="noreferrer"><img src="/images/orcid_16x16.png" alt="ORCID" /> {orcid}</a>}
      {isPresent(agent.electronicMailAddress) && <a href={`mailto:${agent.electronicMailAddress}`}><MailOutlined /> Email</a>}
    </div>
  </div>
</li>;

const formatCoordinate = (value, [positive, negative]) => {
  const number = Number(value);
  return isPresent(value) && !isNaN(number) ? `${Math.abs(number).toFixed(2)}° ${number < 0 ? negative : positive}` : null;
};
const formatRange = (from, to) => from && to ? (from === to ? from : `${from} – ${to}`) : from || to || null;

const About = ({ dataset, project, people, overview, gbif, license, onSelectSample }) => {
  const metadata = dataset.metadata || {};
  const { geoJson, composition, genes } = overview;
  const period = overview.period || metadata.temporalCoverage;
  const geo = metadata.geographicCoverage;
  const geographicDescription = geo?.geographicDescription || metadata.geographicDescription;
  const taxonomicDescription = metadata.taxonomicCoverage?.generalTaxonomicCoverage || metadata.generalTaxonomicCoverage;
  const lab = getLabDetails({ ...(genes?.length ? { target_gene: genes.join(", ") } : {}), ...dataset.mapping?.defaultValues });
  const faire = parseFaireDescription(metadata.faire_description);
  const steps = asArray(metadata.methodSteps);
  const references = asArray(metadata.bibliographicReferences);
  const keywords = asArray(metadata.keywords);

  const coordinates = (geoJson?.features || []).map(({ geometry }) => geometry?.coordinates).filter(isPresent);
  const range = (axis, names) => {
    const values = coordinates.map(point => Number(point[axis])).filter(value => !isNaN(value));
    return values.length === 0 ? null : formatRange(
      formatCoordinate(values.reduce((a, b) => Math.min(a, b)), names),
      formatCoordinate(values.reduce((a, b) => Math.max(a, b)), names)
    );
  };
  const hasLab = lab.primers.length > 0 || lab.details.length > 0;

  const sections = [
    {
      key: "description",
      title: "Description",
      when: isPresent(metadata.description) || keywords.length > 0,
      content: <>
        {isPresent(metadata.description) && <Prose>{metadata.description}</Prose>}
        {keywords.length > 0 && <div className="dp-keywords">{keywords.map(keyword => <Tag key={keyword}>{keyword}</Tag>)}</div>}
      </>
    },
    {
      key: "where-and-when",
      title: "Where and when",
      when: coordinates.length > 0 || isPresent(period) || isPresent(geographicDescription),
      content: <>
        {isPresent(geographicDescription) && <Prose>{geographicDescription}</Prose>}
        {coordinates.length > 0 && <div className="dp-map"><LeafletMap geoJson={geoJson} onFeatureClick={onSelectSample} /></div>}
        <Facts facts={[
          ["Collected", isPresent(period) ? formatRange(isPresent(period.from) ? formatDate(period.from) : null, isPresent(period.to) ? formatDate(period.to) : null) : null],
          ["Latitude", range(1, ["N", "S"])],
          ["Longitude", range(0, ["E", "W"])]
        ]} />
      </>
    },
    {
      key: "taxa",
      title: "What was found",
      when: !!composition || isPresent(taxonomicDescription),
      content: <>
        {isPresent(taxonomicDescription) && <Prose>{taxonomicDescription}</Prose>}
        {composition && <>
          <p className="dp-muted">The most common {composition.ranks}, as the average share of the reads in a sample</p>
          <Composition composition={composition} />
        </>}
      </>
    },
    {
      key: "methods",
      title: "Methods",
      when: steps.length > 0 || hasLab || faire.length > 0 || isPresent(metadata.studyExtent) || isPresent(metadata.samplingDescription),
      content: <>
        <Part title="Study extent">{metadata.studyExtent}</Part>
        <Part title="Sampling">{metadata.samplingDescription}</Part>
        {steps.length > 0 && <div className="dp-part">
          <h3>Step by step</h3>
          <Timeline items={steps.map(step => ({ children: <Prose>{step}</Prose> }))} />
        </div>}
        {hasLab && <div className="dp-part">
          <h3>Sequencing</h3>
          <Facts facts={[
            ...lab.details.filter(({ term }) => term.startsWith("target")).map(({ label, value }) => [label, value]),
            ...lab.primers.map(({ direction, name, sequence }) => [
              `${direction === "forward" ? "Forward" : "Reverse"} primer`,
              <span>{isPresent(name) && `${name} `}{isPresent(sequence) && <code className="dp-primer">{sequence}</code>}</span>
            ]),
            ...lab.details.filter(({ term }) => !term.startsWith("target")).map(({ label, value }) => [label, value])
          ]} />
        </div>}
        {faire.length > 0 && <Collapse ghost className="dp-collapse" items={[{
          key: "faire",
          label: `Bioinformatics and screening parameters (${faire.length})`,
          children: <Facts facts={faire.map(({ term, value, comment }) => [term, comment ? `${value}\n${comment}` : value])} />
        }]} />}
      </>
    },
    {
      key: "project",
      title: "Project",
      when: ["title", "identifier", "description", "funding", "studyAreaDescription", "designDescription"].some(key => isPresent(project?.[key])),
      content: <>
        {isPresent(project?.title) && project.title !== metadata.title && <p className="dp-lead">{project.title}</p>}
        {isPresent(project?.description) && <Prose>{project.description}</Prose>}
        <Part title="Study area">{project?.studyAreaDescription}</Part>
        <Part title="Design">{project?.designDescription}</Part>
        <Part title="Funding">{project?.funding}</Part>
        <Part title="Identifier">{project?.identifier}</Part>
      </>
    },
    {
      key: "people",
      title: "People",
      when: people.length > 0,
      content: <ul className="dp-people">{people.map(person => <Person key={person.name} {...person} />)}</ul>
    },
    {
      key: "references",
      title: "References",
      when: references.length > 0,
      content: <ol className="dp-references">{references.map(({ key, value }, i) => <li key={key || i}>
        {value}{" "}
        {isPresent(key) && <a href={`https://doi.org/${`${key}`.replace(/^https?:\/\/(dx\.)?doi\.org\//, "")}`} target="_blank" rel="noreferrer">{key}</a>}
      </li>)}</ol>
    },
    {
      key: "citation",
      title: "How to cite",
      when: isPresent(gbif?.citation),
      content: <div className="dp-citation">
        <Typography.Paragraph copyable={{ text: gbif?.citation, icon: <span><CopyOutlined /> Copy</span> }}>{gbif?.citation}</Typography.Paragraph>
      </div>
    }
  ].filter(({ when }) => when);

  const doi = `${metadata.doi || ""}`.replace(/^https?:\/\/(dx\.)?doi\.org\//, "");
  const details = [
    ["License", license?.url ? <a href={license.url} target="_blank" rel="noreferrer">{license.title}</a> : metadata.license],
    ["Publisher", gbif?.publisher ? <a href={`https://www.gbif.org/publisher/${gbif.publisherKey}`} target="_blank" rel="noreferrer">{gbif.publisher}</a> : metadata.publisher],
    ["Published on GBIF", gbif?.created && formatDate(gbif.created)],
    ["Website", isPresent(metadata.url) ? `${metadata.url}` : null],
    // The DOI from GBIF is at the top of the page. This one is for the original publication or data
    ["Related DOI", doi && doi !== gbif?.doi ? <a href={`https://doi.org/${doi}`} target="_blank" rel="noreferrer">{doi}</a> : null]
  ].filter(([, value]) => value);

  return <div className="dp-columns">
    <div className="dp-main">
      {sections.map(({ key, title, content }) => <section key={key} id={key} className="dp-card">
        <h2>{title}</h2>
        {content}
      </section>)}
    </div>
    <aside className="dp-side">
      {details.length > 0 && <div className="dp-card dp-card-small">
        <h2>Details</h2>
        <Facts facts={details} />
      </div>}
      {sections.length > 1 && <nav className="dp-card dp-card-small dp-contents" aria-label="On this page">
        <h2>On this page</h2>
        <Anchor affix={false} offsetTop={16} targetOffset={16} onClick={event => event.preventDefault()}
          items={sections.map(({ key, title }) => ({ key, href: `#${key}`, title }))} />
      </nav>}
    </aside>
  </div>;
};

export default About;
