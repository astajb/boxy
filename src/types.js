// Storage types: label, plural, and a line icon for each.
const A = 'fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
const TYPES = {
  tote: { label: "Tote", plural: "Totes", icon: `<svg viewBox="0 0 24 24" ${A}><rect x="2" y="7" width="20" height="3" rx=".8"/><path d="M3.6 10l1.1 8.4a1.3 1.3 0 0 0 1.3 1.1h12a1.3 1.3 0 0 0 1.3-1.1L20.4 10"/><path d="M2.6 10v2.4h2.2M21.4 10v2.4h-2.2"/><path d="M9 7V5.6h6V7"/><path d="M8 15h8"/></svg>` },
  bin: { label: "Bin", plural: "Bins", icon: `<svg viewBox="0 0 24 24" ${A}><path d="M2.5 8h19"/><path d="M4 8l1.3 10.7a1.3 1.3 0 0 0 1.3 1.1h10.8a1.3 1.3 0 0 0 1.3-1.1L20 8"/><path d="M3.5 8l1-2.8h15l1 2.8"/><rect x="8.5" y="11.5" width="7" height="3.4" rx=".6"/></svg>` },
  shelf_bin: { label: "Shelf bin", plural: "Shelf bins", icon: `<svg viewBox="0 0 24 24" ${A}><path d="M2.5 7.5v10.3a1.2 1.2 0 0 0 1.2 1.2h16.6a1.2 1.2 0 0 0 1.2-1.2v-5"/><path d="M2.5 7.5h2l14.8 4.4"/><path d="M19.3 11.9l2.2.9"/><path d="M14.5 14.8h5v2.3h-5z"/></svg>` },
  box: { label: "Box", plural: "Boxes", icon: `<svg viewBox="0 0 24 24" ${A}><path d="M12 2.8l8.5 4.2v10L12 21.2 3.5 17V7z"/><path d="M3.5 7L12 11.2 20.5 7"/><path d="M12 11.2v10"/><path d="M7.8 4.9l8.5 4.2v3.4"/></svg>` },
  container: { label: "Container", plural: "Containers", icon: `<svg viewBox="0 0 24 24" ${A}><rect x="6" y="2.8" width="12" height="3.6" rx="1"/><path d="M9 6.4v.6c-2 .6-3.5 2.1-3.5 4.1v7.4a2.2 2.2 0 0 0 2.2 2.2h8.6a2.2 2.2 0 0 0 2.2-2.2v-7.4c0-2-1.5-3.5-3.5-4.1v-.6"/><path d="M9 2.8v3.6M12 2.8v3.6M15 2.8v3.6"/><path d="M8.5 13.5h7"/></svg>` },
  asset: { label: "Asset", plural: "Assets", icon: `<svg viewBox="0 0 24 24" ${A}><rect x="4.5" y="4.5" width="15" height="10.5" rx="1.3"/><path d="M2 18.5h20l-1.3-3.5H3.3z"/><path d="M10.5 16.8h3"/></svg>` },
};

const typeOf = (key) => TYPES[key] || TYPES.tote;

module.exports = { TYPES, typeOf };
