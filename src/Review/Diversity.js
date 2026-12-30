import React, { useEffect, useMemo, useState } from "react";
import { Empty, Flex, Row, Segmented, Select, Spin, Typography } from "antd";
import Highcharts from "highcharts";
import HC_exporting from "highcharts/modules/exporting";
import HC_more from "highcharts/highcharts-more";
import HighchartsReact from "highcharts-react-official";
import axios from "axios";
import config from "../config";
import Help from "../Components/Help";
import { numberFormatter } from "../Util/formatters";
import { escapeHtml } from "../Util/html";
import Rarefaction from "./Rarefaction";
import Accumulation from "./Accumulation";
const { Text } = Typography;
HC_exporting(Highcharts);
HC_more(Highcharts);

const MEASURES = {
  otuCount: { label: "OTU richness", axisTitle: "Number of OTUs" },
  shannon: { label: "Shannon", axisTitle: "Shannon diversity" }
};
const RAREFACTION = "rarefaction";
const ACCUMULATION = "accumulation";
const READS = "readCount";
// More groups than this cannot be read in the chart
const MAX_GROUPS = 30;
// With fewer samples than this, a box says less than the points themselves
const MIN_SAMPLES_FOR_BOX = 5;

const POINT = { color: "rgba(44, 123, 182, 0.6)", marker: { radius: 3 } };
const SELECTED_POINT = { color: "#d4380d", marker: { radius: 6 } };

const isBlank = value => value === null || value === undefined || `${value}`.trim() === "";
const byName = new Intl.Collator("en", { numeric: true }).compare;

/**
 * Text like "5,27" is numbers with a decimal comma, if all values of the field can be. "1,234" could
 * also be a thousand, so at least one value must have a comma that is not followed by three digits.
 */
const readDecimalCommas = (values) => {
  const present = values.filter(v => !isBlank(v)).map(v => `${v}`.trim());
  const isDecimalComma = present.every(v => /^-?\d+(,\d+)?$/.test(v)) && present.some(v => /,(?!\d{3}$)/.test(v));
  return isDecimalComma ? values.map(v => isBlank(v) ? null : Number(`${v}`.trim().replace(",", "."))) : values;
};

/** Is the field numbers, or text that divides the samples into groups? Otherwise it cannot be used. */
const getFieldType = (values) => {
  const present = values.filter(v => !isBlank(v));
  const distinct = new Set(present.map(String)).size;
  if (distinct < 2) {
    return null;
  }
  if (present.every(v => typeof v === "number")) {
    return "number";
  }
  return distinct <= MAX_GROUPS ? "groups" : null;
};

const quantile = (sorted, q) => {
  const position = (sorted.length - 1) * q;
  const below = Math.floor(position);
  const above = Math.ceil(position);
  return sorted[below] + (sorted[above] - sorted[below]) * (position - below);
};

/** The whiskers reach the last value within 1.5 x the height of the box, as is usual */
const getBox = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const [q1, median, q3] = [0.25, 0.5, 0.75].map(q => quantile(sorted, q));
  const reach = 1.5 * (q3 - q1);
  return {
    low: sorted.find(v => v >= q1 - reach),
    q1,
    median,
    q3,
    high: sorted.findLast(v => v <= q3 + reach)
  };
};

const getChartOptions = ({ points, groups, measure, compareBy, selectedSample, onSampleClick }) => {
  const onReads = compareBy === READS;
  const series = [];
  if (groups) {
    series.push({
      type: "boxplot",
      name: "Box",
      enableMouseTracking: false,
      color: "#8c8c8c",
      fillColor: "#fafafa",
      medianWidth: 2,
      data: groups.flatMap(({ values }, x) => values.length >= MIN_SAMPLES_FOR_BOX ? [{ x, ...getBox(values) }] : [])
    });
  }
  series.push({
    type: "scatter",
    name: "Sample",
    turboThreshold: 0,
    jitter: { x: groups ? 0.15 : 0 },
    cursor: "pointer",
    marker: { symbol: "circle" },
    // Every point has a color and a size, as Highcharts keeps the old ones when they are left out
    data: points.map(({ sample, x, y }) => ({
      sample, x, y, ...(sample === selectedSample ? SELECTED_POINT : POINT)
    })),
    point: { events: { click: e => onSampleClick(e.point.sample) } }
  });
  return {
    chart: { zoomType: groups ? "y" : "xy", animation: false, height: 500 },
    title: { text: "" },
    subtitle: { text: "Click to inspect a sample" },
    legend: { enabled: false },
    credits: { enabled: false },
    xAxis: groups
      ? { categories: groups.map(({ name, values }) => `${name} (n=${values.length})`), title: { text: compareBy } }
      : { type: onReads ? "logarithmic" : "linear", title: { text: onReads ? "Number of reads" : compareBy } },
    yAxis: { min: 0, title: { text: MEASURES[measure].axisTitle } },
    tooltip: {
      formatter() {
        const { sample, x, y } = this.point.options;
        const xText = groups ? groups[x].name : numberFormatter.format(x);
        return `<b>${escapeHtml(sample)}</b><br/>${MEASURES[measure].label}: ${numberFormatter.format(y)}<br/>${escapeHtml(onReads ? "Reads" : compareBy)}: ${escapeHtml(xText)}`;
      }
    },
    plotOptions: { series: { animation: false } },
    series
  };
};

const Diversity = ({ datasetKey, samples, loading, selectedSample, onSampleClick }) => {
  const [diversity, setDiversity] = useState(null);
  const [failed, setFailed] = useState(false);
  const [measure, setMeasure] = useState("otuCount");
  const [compareBy, setCompareBy] = useState(READS);

  useEffect(() => {
    let current = true;
    setDiversity(null);
    setFailed(false);
    setCompareBy(READS);
    if (datasetKey) {
      axios.get(`${config.backend}/dataset/${datasetKey}/data/diversity`)
        .then(res => current && setDiversity(res.data))
        .catch(error => {
          console.log(error);
          if (current) {
            setFailed(true);
          }
        });
    }
    return () => { current = false };
  }, [datasetKey]);

  const fields = useMemo(() => Object.fromEntries(Object.entries(samples || {})
    .filter(([field]) => !["id", READS].includes(field))
    .map(([field, text]) => {
      const values = readDecimalCommas(text);
      return [field, { values, type: getFieldType(values) }];
    })
    .filter(([, { type }]) => type)), [samples]);

  const { options, missing } = useMemo(() => {
    if (!diversity || !samples?.id || !MEASURES[measure]) {
      return {};
    }
    const values = compareBy === READS ? diversity.readCount : (fields[compareBy]?.values || []);
    const all = samples.id.map((id, i) => ({ sample: `${id}`, x: values[i], y: diversity[measure][i] }));
    // A sample without reads has no place on a logarithmic axis, and no Shannon diversity
    const shown = all.filter(({ x, y }, i) => diversity.readCount[i] > 0 && !isBlank(x) && !isBlank(y));
    let points = shown;
    let groups;
    if (fields[compareBy]?.type === "groups") {
      const byGroup = new Map();
      shown.forEach(({ x, y }) => byGroup.set(`${x}`, [...(byGroup.get(`${x}`) || []), y]));
      groups = [...byGroup].map(([name, values]) => ({ name, values })).sort((a, b) => byName(a.name, b.name));
      const position = new Map(groups.map(({ name }, i) => [name, i]));
      points = shown.map(point => ({ ...point, x: position.get(`${point.x}`) }));
    }
    return {
      missing: all.length - shown.length,
      options: getChartOptions({ points, groups, measure, compareBy, selectedSample: `${selectedSample}`, onSampleClick })
    };
  }, [diversity, samples, fields, measure, compareBy, selectedSample, onSampleClick]);

  // Accumulation curves can only be compared by groups. The field is kept for the other plots
  const groupBy = fields[compareBy]?.type === "groups" ? compareBy : null;
  const compareByOptions = measure === ACCUMULATION
    ? [{ value: READS, label: "All samples" }, ...Object.keys(fields).filter(field => fields[field].type === "groups").map(field => ({ value: field, label: field }))]
    : [{ value: READS, label: "Number of reads" }, ...Object.keys(fields).map(field => ({ value: field, label: field }))];

  if (failed || (!loading && !samples?.id)) {
    return <Empty style={{ padding: "48px" }} description="The diversity of the samples could not be loaded" />;
  }
  if (!diversity || !samples?.id) {
    return <Row justify="center" style={{ padding: "48px" }}><Spin size="large" /></Row>;
  }
  return <>
    <Flex wrap="wrap" align="center" justify="space-between" gap="8px 16px">
      {measure !== RAREFACTION && <Flex align="center" gap={8} style={{ flex: "1 1 200px", maxWidth: 400 }}>
        <span style={{ whiteSpace: "nowrap" }}>Compare by:</span>
        <Select
          showSearch
          value={measure === ACCUMULATION ? groupBy || READS : compareBy}
          onChange={setCompareBy}
          style={{ flex: 1, minWidth: 0 }}
          options={compareByOptions}
        />
      </Flex>}
      <Flex align="center" gap={8} style={{ marginLeft: "auto" }}>
        <Segmented
          value={measure}
          onChange={setMeasure}
          options={[
            ...Object.entries(MEASURES).map(([value, { label }]) => ({ value, label })),
            { value: RAREFACTION, label: "Rarefaction" },
            { value: ACCUMULATION, label: "Accumulation" }
          ]}
        />
        {/* Without a width of its own, the popover flickers when there is little room to the right */}
        <Help title="Diversity of the samples" content={<ul style={{ boxSizing: "border-box", width: "min(400px, calc(100vw - 48px))" }}>
          <li><b>OTU richness</b> is the number of OTUs/ASVs in a sample. It usually increases with the number of reads, so samples with very different read counts are hard to compare.</li>
          <li><b>Shannon</b> (<a href="https://en.wikipedia.org/wiki/Diversity_index#Shannon_index" target="_blank" rel="noreferrer">Shannon index</a>, natural logarithm) also takes into account how evenly the reads are distributed. Reads do not directly reflect how much there is of a species.</li>
          <li><b>Rarefaction</b> (<a href="https://en.wikipedia.org/wiki/Rarefaction_(ecology)" target="_blank" rel="noreferrer">rarefaction curves</a>) shows how many OTUs to expect in a sample if it had fewer reads. A curve that flattens out means that more reads would probably not have found many more OTUs. If OTUs with a single read were removed from the data, the curves flatten out too early.</li>
          <li><b>Accumulation</b> (<a href="https://en.wikipedia.org/wiki/Species_discovery_curve" target="_blank" rel="noreferrer">species accumulation curve</a>) shows how many OTUs to expect in total in fewer of the samples. A curve that flattens out means that more samples like these would probably not add many new OTUs. It often keeps rising, as rare OTUs and sequencing errors keep adding new ones. Only text fields can be used to compare.</li>
          <li>Fields with numbers are shown as points, and fields with text as boxes: the median, the middle half of the samples, and whiskers to the last sample within 1.5 times the height of the box. Groups with fewer than {MIN_SAMPLES_FOR_BOX} samples have no box.</li>
          <li>Text fields with more than {MAX_GROUPS} different values, and fields with the same value for all samples, cannot be selected.</li>
        </ul>} />
      </Flex>
    </Flex>
    {measure === RAREFACTION && <Rarefaction datasetKey={datasetKey} sampleIds={samples.id} selectedSample={selectedSample} onSampleClick={onSampleClick} />}
    {measure === ACCUMULATION && <Accumulation datasetKey={datasetKey} groupBy={groupBy} />}
    {/* A new chart for each field, as Highcharts keeps settings from the last one */}
    {options && <HighchartsReact key={compareBy} highcharts={Highcharts} options={options} />}
    {missing > 0 && <Text type="secondary">
      {numberFormatter.format(missing)} {missing === 1 ? "sample is" : "samples are"} not shown, because {missing === 1 ? "it has" : "they have"} no reads or no value for this field.
    </Text>}
  </>;
};

export default Diversity;
