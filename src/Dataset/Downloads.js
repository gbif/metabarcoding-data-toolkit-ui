import React from "react";
import { Button, Popover } from "antd";
import { BarChartOutlined, DownloadOutlined, WarningOutlined } from "@ant-design/icons";
import { Link } from "react-router-dom";
import config from "../config";

const FORMATS = {
  DWC: ["Darwin Core Archive", "The standard format of GBIF and OBIS: occurrences, with the DNA sequences and the measurements of the samples."],
  DWCDP: ["Darwin Core Data Package", "The newer publishing format of GBIF, as related tables in CSV files."],
  DWCDP_PARQUET: ["Darwin Core Data Package, Parquet", "The same tables in Parquet files, for fast analysis in R, Python or DuckDB."],
  "BIOM 2.1": ["BIOM 2.1 (HDF5)", "The OTU table with taxonomy and sample metadata, for tools such as QIIME 2 and phyloseq."],
  "BIOM 1.0": ["BIOM 1.0 (JSON)", "The same OTU table as text, for tools that do not read HDF5."]
};
const ORDER = Object.keys(FORMATS);

const formatSize = (megabytes) => {
  if (!megabytes) {
    return null;
  }
  if (megabytes < 0.1) {
    return `${Math.max(1, Math.round(megabytes * 1024))} KB`;
  }
  return megabytes < 1000 ? `${Number(megabytes.toFixed(megabytes < 10 ? 1 : 0))} MB` : `${(megabytes / 1024).toFixed(1)} GB`;
};

const Downloads = ({ dataset }) => {
  const files = [...(dataset.filesAvailable || [])].sort((a, b) => (ORDER.indexOf(a.format) + 1 || 99) - (ORDER.indexOf(b.format) + 1 || 99));
  const issues = dataset.processingErrors?.hdf5 || [];
  return <div className="dp-downloads">
    {files.map(({ fileName, format, size }) => {
      const [title, description] = FORMATS[format] || [format, null];
      return <div className="dp-card" key={fileName}>
        <h2>{title} {format === "BIOM 2.1" && issues.length > 0 && <Popover title={`${issues.length} issues`} content={<ul style={{ maxWidth: 500 }}>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}>
          <WarningOutlined />
        </Popover>}</h2>
        <p>{description}</p>
        <div className="dp-muted">{[fileName, formatSize(size)].filter(Boolean).join(" · ")}</div>
        <div className="dp-buttons">
          <Button icon={<DownloadOutlined />} download={fileName} href={`${config.backend}/dataset/${dataset.id}/file/${fileName}`}>Download</Button>
          {format === "DWCDP_PARQUET" && <Link to={`/dataset/${dataset.id}/dashboard`}><Button type="text" icon={<BarChartOutlined />}>Explore in the dashboard</Button></Link>}
        </div>
      </div>;
    })}
    <p className="dp-muted">How the files were made is in the <a download="log.txt" href={`${config.backend}/dataset/${dataset.id}/log.txt`}>processing log</a>.</p>
  </div>;
};

export default Downloads;
