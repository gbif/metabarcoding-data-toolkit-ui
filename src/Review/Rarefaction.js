import React, { useEffect, useMemo, useState } from "react";
import { Empty, Row, Spin, Typography } from "antd";
import Highcharts from "highcharts";
import HighchartsReact from "highcharts-react-official";
import axios from "axios";
import config from "../config";
import { numberFormatter } from "../Util/formatters";
import { escapeHtml } from "../Util/html";
const { Text } = Typography;

// Every curve has all of these, as Highcharts keeps the old ones when they are left out
const CURVE = { color: "rgba(44, 123, 182, 0.5)", lineWidth: 1, zIndex: 1 };
const SELECTED_CURVE = { color: "#d4380d", lineWidth: 3, zIndex: 2 };

const getChartOptions = ({ curves, sampleIds, selectedIndex, onSampleClick }) => ({
  chart: { type: "line", zoomType: "xy", animation: false, height: 500 },
  title: { text: "" },
  subtitle: { text: "Click to inspect a sample" },
  legend: { enabled: false },
  credits: { enabled: false },
  xAxis: { min: 0, title: { text: "Number of reads" } },
  yAxis: { min: 0, title: { text: "Expected number of OTUs" } },
  tooltip: {
    formatter() {
      return `<b>${escapeHtml(this.series.name)}</b><br/>${numberFormatter.format(Math.round(this.y))} OTUs in ${numberFormatter.format(this.x)} reads`;
    }
  },
  plotOptions: {
    series: {
      animation: false,
      cursor: "pointer",
      stickyTracking: false,
      marker: { enabled: false, symbol: "circle" },
      events: { click() { onSampleClick(this.name) } }
    }
  },
  series: curves.map(({ sampleIndex, reads, otus }) => ({
    id: `${sampleIndex}`,
    name: `${sampleIds[sampleIndex]}`,
    data: reads.map((n, i) => [n, otus[i]]),
    ...(sampleIndex === selectedIndex ? SELECTED_CURVE : CURVE)
  }))
});

const getCurves = async (datasetKey, params) =>
  (await axios.get(`${config.backend}/dataset/${datasetKey}/data/rarefaction`, { params })).data;

const Rarefaction = ({ datasetKey, sampleIds, selectedSample, onSampleClick }) => {
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
  // the curve of the selected sample, when it is not one of those in the result
  const [extraCurve, setExtraCurve] = useState(null);

  useEffect(() => {
    let current = true;
    setResult(null);
    setFailed(false);
    getCurves(datasetKey)
      .then(data => current && setResult(data))
      .catch(error => {
        console.log(error);
        if (current) {
          setFailed(true);
        }
      });
    return () => { current = false };
  }, [datasetKey]);

  const selectedIndex = useMemo(() => sampleIds.findIndex(id => `${id}` === `${selectedSample}`), [sampleIds, selectedSample]);

  useEffect(() => {
    let current = true;
    setExtraCurve(null);
    if (result?.wholeNumbers && selectedIndex !== -1 && !result.curves.some(c => c.sampleIndex === selectedIndex)) {
      getCurves(datasetKey, { sample: selectedIndex })
        .then(({ curves }) => current && setExtraCurve(curves[0] || null))
        .catch(error => console.log(error));
    }
    return () => { current = false };
  }, [datasetKey, result, selectedIndex]);

  const options = useMemo(() => result?.curves.length > 0 && getChartOptions({
    curves: extraCurve ? [...result.curves, extraCurve] : result.curves,
    sampleIds,
    selectedIndex,
    onSampleClick
  }), [result, extraCurve, sampleIds, selectedIndex, onSampleClick]);

  if (failed) {
    return <Empty style={{ padding: "48px" }} description="The rarefaction curves could not be loaded" />;
  }
  if (!result) {
    return <Row justify="center" style={{ padding: "48px" }}><Spin size="large" /></Row>;
  }
  if (!options) {
    return <Empty style={{ padding: "48px" }} description={result.wholeNumbers
      ? "There are no samples with reads"
      : "Rarefaction curves need read counts in whole numbers, but this dataset has decimals"} />;
  }
  return <>
    <HighchartsReact highcharts={Highcharts} options={options} />
    {result.sampleCount > result.curves.length && <Text type="secondary">
      Showing {numberFormatter.format(result.curves.length)} of {numberFormatter.format(result.sampleCount)} samples, spread evenly from the one with the fewest to the one with the most reads. A sample you select is always shown.
    </Text>}
  </>;
};

export default Rarefaction;
