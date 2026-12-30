import _ from "lodash";

export const isPresent = (value) => {
  if (value === null || value === undefined) return false;
  if (_.isArray(value)) return value.some(isPresent);
  if (_.isPlainObject(value)) return Object.values(value).some(isPresent);
  return `${value}`.trim() !== "";
};

export const asArray = (value) => (_.isArray(value) ? value : [value]).filter(isPresent);

const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
export const formatDate = (value) => {
  // createdAt can be milliseconds as text
  const date = new Date(/^\d{11,}$/.test(`${value}`) ? Number(value) : value);
  return isNaN(date.getTime()) ? `${value}` : dateFormat.format(date);
};

export const getName = (agent) => [agent?.givenName, agent?.surName].filter(isPresent).join(" ") || agent?.organizationName || "";

export const getOrcid = (agent) => `${agent?.userId || ""}`.match(/\d{4}-\d{4}-\d{4}-\d{3}[\dX]/i)?.[0];

const ROLES = [
  ["creator", "Creator"],
  ["contact", "Contact"],
  ["metadataProvider", "Metadata provider"],
  ["associatedParty", "Associated party"]
];

/** Everyone in the metadata once, with all their roles, as the creator is often the contact as well */
export const getPeople = (metadata, project) => {
  const people = [];
  const add = (agent, role) => {
    const name = getName(agent);
    if (!name) {
      return;
    }
    const orcid = getOrcid(agent);
    const known = people.find(p => (orcid && p.orcid ? p.orcid === orcid : p.name.toLowerCase() === name.toLowerCase()));
    if (known) {
      known.roles = _.uniq([...known.roles, role]);
      known.orcid = known.orcid || orcid;
      known.agent = { ..._.pickBy(agent, isPresent), ..._.pickBy(known.agent, isPresent) };
    } else {
      people.push({ name, orcid, agent, roles: [role] });
    }
  };
  ROLES.forEach(([key, role]) => asArray(metadata?.[key]).forEach(agent => add(agent, isPresent(agent.role) && key === "associatedParty" ? _.upperFirst(_.lowerCase(agent.role)) : role)));
  asArray(project?.personnel).forEach(agent => add(agent, "Project personnel"));
  return people;
};

/**
 * Saved metadata has both a project object and flat keys such as projectTitle, that the form uses.
 * The object is preferred, so nothing is shown twice.
 */
export const getProject = (metadata) => {
  if (isPresent(metadata?.project)) return metadata.project;
  const flat = {
    identifier: metadata?.projectIdentifier,
    title: metadata?.projectTitle,
    personnel: metadata?.projectPersonnel,
    description: metadata?.projectDescription,
    funding: metadata?.projectFunding,
    studyAreaDescription: metadata?.projectStudyAreaDescription,
    designDescription: metadata?.projectDesignDescription
  };
  return isPresent(flat) ? flat : null;
};

const unescapeXml = (text) => `${text ?? ""}`
  .replace(/&lt;/g, "<")
  .replace(/&gt;/g, ">")
  .replace(/&quot;/g, '"')
  .replace(/&apos;/g, "'")
  .replace(/&amp;/g, "&");

/**
 * The faire_description is DocBook, that converters/faire.js in the backend makes from the uploaded file:
 *   <listitem><para><emphasis>TERM</emphasis>: VALUE</para><para>COMMENT</para></listitem>
 * It is read as text here, so nothing from the file ends up as markup in the page.
 */
export const parseFaireDescription = (docbook) => (`${docbook || ""}`.match(/<listitem>[\s\S]*?<\/listitem>/g) || []).flatMap(item => {
  const head = item.match(/<emphasis>([\s\S]*?)<\/emphasis>:\s*([\s\S]*?)<\/para>/);
  if (!head) {
    return [];
  }
  const paras = item.match(/<para>[\s\S]*?<\/para>/g) || [];
  return [{
    term: unescapeXml(head[1]).trim(),
    value: unescapeXml(head[2]).trim(),
    comment: paras.length > 1 ? unescapeXml(paras.at(-1).replace(/<\/?para>/g, "")).trim() : null
  }];
});

const LAB_TERMS = [
  ["target_gene", "Marker gene"],
  ["target_subfragment", "Region"],
  ["targetTaxonomicAssay", "Target group"],
  ["ampliconSize", "Amplicon size"],
  ["platform", "Platform"],
  ["instrument", "Instrument"],
  ["seq_meth", "Sequencing method"],
  ["lib_layout", "Library layout"],
  ["otu_db", "Reference database"],
  ["otu_seq_comp_appr", "Sequence comparison"],
  ["sop", "Protocol"],
  ["sop_bioinformatics", "Bioinformatics protocol"]
];
const isAnswer = (value) => isPresent(value) && !/^(not (applicable|provided|collected)|n\/?a|missing\b.*)$/i.test(`${value}`.trim());

/** How the samples were sequenced, from the values that are the same for the whole dataset */
export const getLabDetails = (defaultValues = {}) => {
  const primers = ["forward", "reverse"].map(direction => ({
    direction,
    name: defaultValues[`pcr_primer_name_${direction}`],
    sequence: defaultValues[`pcr_primer_${direction}`]
  })).filter(({ name, sequence }) => isAnswer(name) || isAnswer(sequence));
  return {
    primers,
    details: LAB_TERMS.filter(([term]) => isAnswer(defaultValues[term])).map(([term, label]) => ({
      term, label,
      // ontology ids such as [OBI_0002003] say nothing to most readers
      value: `${defaultValues[term]}`.replace(/\s*\[\w+[_:]\d+\]/g, "").replaceAll("|", " | ")
    }))
  };
};
