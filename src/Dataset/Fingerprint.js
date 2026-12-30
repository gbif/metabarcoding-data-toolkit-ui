import React, { useEffect, useRef, useState } from "react";

// The same hues in steps for a dark and for a light background. Neighbours can be told apart with
// color vision deficiencies.
const ON_DARK = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef"];
const ON_LIGHT = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2"];
const GREYS = { "Other taxa": ["#7d9089", "#a9b5b0"], "Not classified": ["#40594f", "#dbe2df"] };

export const getColor = (taxon, i, dark) => GREYS[taxon]?.[dark ? 0 : 1] || (dark ? ON_DARK : ON_LIGHT)[i];

const HEIGHT = 88;
const percent = new Intl.NumberFormat("en-GB", { style: "percent", maximumFractionDigits: 0 });

/** The composition of every sample as a barcode: a stripe for each, or for some neighbours if there are many */
const Fingerprint = ({ composition, onSelect }) => {
  const { samples, taxa, ranks } = composition;
  const canvasRef = useRef();
  const [width, setWidth] = useState(0);
  const [hovered, setHovered] = useState(null);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
    observer.observe(canvasRef.current.parentElement);
    return () => observer.disconnect();
  }, []);

  const perStripe = Math.max(1, Math.ceil(samples.length / Math.max(1, width / 2)));
  const count = Math.ceil(samples.length / perStripe);
  const getStripe = (index) => ({ first: index * perStripe, last: Math.min((index + 1) * perStripe, samples.length) - 1 });
  const getShare = (taxon, { first, last }) => {
    let sum = 0;
    for (let i = first; i <= last; i++) {
      sum += taxon.values[i];
    }
    return sum / (last - first + 1);
  };

  useEffect(() => {
    if (!width) {
      return;
    }
    const canvas = canvasRef.current;
    const scale = window.devicePixelRatio || 1;
    canvas.width = width * scale;
    canvas.height = HEIGHT * scale;
    const context = canvas.getContext("2d");
    context.scale(scale, scale);
    const stripeWidth = width / count;
    const gap = stripeWidth >= 4 ? 1 : 0;
    for (let index = 0; index < count; index++) {
      const stripe = getStripe(index);
      // whole pixels, so there are no blurred edges between the stripes
      const left = Math.round(index * stripeWidth);
      const right = Math.round((index + 1) * stripeWidth) - gap;
      let top = 0;
      taxa.forEach((taxon, i) => {
        const height = getShare(taxon, stripe) * HEIGHT;
        context.fillStyle = getColor(taxon.name, i, true);
        context.fillRect(left, top, right - left, height);
        top += height;
      });
    }
  }, [width, composition]); // eslint-disable-line react-hooks/exhaustive-deps

  const getIndex = (event) => {
    const { left, width: shown } = canvasRef.current.getBoundingClientRect();
    return Math.min(count - 1, Math.max(0, Math.floor((event.clientX - left) / shown * count)));
  };
  const stripe = hovered !== null && hovered < count ? getStripe(hovered) : null;
  const most = stripe && taxa.map(taxon => ({ name: taxon.name, share: getShare(taxon, stripe) })).sort((a, b) => b.share - a.share).slice(0, 3);
  const position = stripe && (hovered + 0.5) / count * 100;

  return <div className="dp-fingerprint">
    <canvas
      ref={canvasRef}
      role="img"
      aria-label={`The most common ${ranks} in each of the ${samples.length} samples`}
      style={{ width: "100%", height: HEIGHT }}
      onMouseMove={event => setHovered(getIndex(event))}
      onMouseLeave={() => setHovered(null)}
      onClick={event => {
        const { first, last } = getStripe(getIndex(event));
        onSelect(first === last ? samples[first] : null);
      }}
    />
    {stripe && <div className="dp-tooltip" style={{ left: `clamp(110px, ${position}%, calc(100% - 110px))` }}>
      <b>{stripe.first === stripe.last ? samples[stripe.first] : `Average of ${perStripe} samples`}</b>
      {most.map(({ name, share }) => <div key={name}>{name} {percent.format(share)}</div>)}
    </div>}
  </div>;
};

export default Fingerprint;
