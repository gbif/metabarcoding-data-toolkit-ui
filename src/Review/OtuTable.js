import React, { useState } from "react";
import { Button, Col, Empty, Flex, Row, Segmented, Table, Typography } from "antd";
import DnaSequence from "../Components/DnaSequence";
import { numberFormatter } from "../Util/formatters";
const { Text } = Typography;

const LISTS = {
  mostFrequent: { label: "Frequent", description: "The OTUs found in most samples" },
  leastFrequent: { label: "Rare", description: "The OTUs found in fewest samples, leaving out those found in only one" }
};

const formatTaxonomy = (record, truncate = true) => {
  const taxa = ['kingdom', 'phylum', 'class', 'order', 'family', 'genus', 'scientificName'].filter(rank => !!record[rank]).map(rank => record[rank]);
  if (taxa.length > 5 && truncate) {
    return `${taxa[0]}; ${taxa[1]};...${taxa[taxa.length - 3]}; ${taxa[taxa.length - 2]}; ${taxa[taxa.length - 1]}`;
  }
  return taxa.join("; ");
};

const expandedRowRender = (record) => <>
  <Row><Col style={{ marginLeft: "48px" }}>{">"}{record?.id} | {formatTaxonomy(record, false)}</Col></Row>
  <Row><Col style={{ marginLeft: "48px" }}><DnaSequence sequence={record?.DNA_sequence} /></Col></Row>
</>;

/** onShowSamples is called with the key of an OTU to show the samples it is in, and with null to show all */
const OtuTable = ({ sampleCountPrOtu, sampleCount, onShowSamples }) => {
  const [list, setList] = useState("mostFrequent");
  const otus = sampleCountPrOtu?.[list];

  return <>
    <Flex wrap="wrap" align="center" justify="space-between" gap="8px 16px" style={{ marginBottom: "8px" }}>
      <Text type="secondary">{LISTS[list].description}</Text>
      <Segmented
        value={list}
        onChange={value => {
          setList(value);
          onShowSamples(null);
        }}
        options={Object.entries(LISTS).map(([value, { label }]) => ({ value, label }))}
      />
    </Flex>
    {otus?.length > 0
      ? <Table
        rowKey="key"
        expandable={{ expandedRowRender }}
        showHeader={false}
        pagination={false}
        dataSource={otus}
        columns={[
          { key: "taxonomy", render: (_, record) => formatTaxonomy(record) },
          {
            key: "samples",
            render: (_, record) => <Button type="link" onClick={() => onShowSamples(record.key)}>
              {`In ${numberFormatter.format(record.val)}/${numberFormatter.format(sampleCount)} samples`}
            </Button>
          }
        ]}
      />
      : <Empty style={{ padding: "48px" }} description="There are no OTUs to show" />}
  </>;
};

export default OtuTable;
