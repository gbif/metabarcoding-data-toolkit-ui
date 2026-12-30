import React, { useEffect, useMemo, useState } from "react";
import { Empty, Row, Spin, Typography } from "antd";
import Highcharts from "highcharts";
import HighchartsReact from "highcharts-react-official";
import axios from "axios";
import config from "../config";
import { numberFormatter } from "../Util/formatters";
import { escapeHtml } from "../Util/html";
const { Text } = Typography;

const byName = new Intl.Collator("en", { numeric: true }).compare;
// There are more groups than colors, so they are told apart by the dashes as well
const DASHES = ["Solid", "ShortDash", "Dot"];

const getChartOptions = (curves, groupBy) => {
  const { colors } = Highcharts.getOptions();
  return {
    chart: { type: "line", zoomType: "xy", animation: false, height: 500 },
    title: { text: "" },
    legend: { enabled: !!groupBy },
    credits: { enabled: false },
    xAxis: { min: 0, allowDecimals: false, title: { text: "Number of samples" } },
    yAxis: { min: 0, title: { text: "Expected number of OTUs" } },
    tooltip: {
      formatter() {
        const name = groupBy ? `<b>${escapeHtml(this.series.name)}</b><br/>` : "";
        return `${name}${numberFormatter.format(Math.round(this.y))} OTUs in ${numberFormatter.format(this.x)} ${this.x === 1 ? "sample" : "samples"}`;
      }
    },
    plotOptions: { series: { animation: false, stickyTracking: false } },
    series: [...curves].sort((a, b) => byName(a.name, b.name)).map(({ name, sampleCount, samples, otus }, i) => ({
      name: groupBy ? `${name} (n=${sampleCount})` : "All samples",
      color: colors[i % colors.length],
      dashStyle: DASHES[Math.floor(i / colors.length) % DASHES.length],
      // a group with one sample is a point, not a line
      marker: { enabled: samples.length === 1, symbol: "circle" },
      data: samples.map((n, j) => [n, otus[j]])
    }))
  };
};

/** groupBy is the metadata field to show a curve for each value of, or null for one curve of all samples */
const Accumulation = ({ datasetKey, groupBy }) => {
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    setResult(null);
    setFailed(false);
    axios.get(`${config.backend}/dataset/${datasetKey}/data/accumulation`, { params: groupBy ? { groupBy } : {} })
      .then(res => current && setResult(res.data))
      .catch(error => {
        console.log(error);
        if (current) {
          setFailed(true);
        }
      });
    return () => { current = false };
  }, [datasetKey, groupBy]);

  const options = useMemo(() => result?.curves.length > 0 && getChartOptions(result.curves, groupBy), [result, groupBy]);

  if (failed) {
    return <Empty style={{ padding: "48px" }} description="The accumulation curve could not be loaded" />;
  }
  if (!result) {
    return <Row justify="center" style={{ padding: "48px" }}><Spin size="large" /></Row>;
  }
  if (!options) {
    return <Empty style={{ padding: "48px" }} description="There are no samples with reads" />;
  }
  return <>
    <HighchartsReact highcharts={Highcharts} options={options} />
    {result.missing > 0 && <Text type="secondary">
      {numberFormatter.format(result.missing)} {result.missing === 1 ? "sample is" : "samples are"} left out, because {result.missing === 1 ? "it has" : "they have"} no reads{groupBy ? " or no value for this field" : ""}.
    </Text>}
  </>;
};

export default Accumulation;
