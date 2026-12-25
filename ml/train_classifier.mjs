/**
 * Reproducible training script for CarbonLens's small invoice line-item classifier.
 * Model: Multinomial Naive Bayes over word unigrams + bigrams (Laplace smoothing).
 * Dataset: SYNTHETIC Indian MSME invoice & utility bill line-item descriptions.
 * Run: node ml/train_classifier.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

// 1. SYNTHETIC labelled dataset (explicitly marked synthetic)
const DATASET = [
  // Primary steel forging stock (ef-steel-virgin)
  { text: 'MS forging round bar 40mm EN8 HSN 7214', label: 'ef-steel-virgin' },
  { text: 'Hot rolled carbon steel plate 12mm sheet', label: 'ef-steel-virgin' },
  { text: 'Alloy steel billet 20MnCr5 forging grade', label: 'ef-steel-virgin' },
  { text: 'HR coil non alloy structural steel 7208', label: 'ef-steel-virgin' },
  { text: 'Bright drawn mild steel hexagonal rod EN1A', label: 'ef-steel-virgin' },
  { text: 'Seamless carbon steel bar forging raw material', label: 'ef-steel-virgin' },
  { text: 'Cold rolled mild steel sheet prime quality', label: 'ef-steel-virgin' },
  { text: 'Iron and non alloy steel bloom billet 7207', label: 'ef-steel-virgin' },
  { text: 'EN24 alloy steel round bar machined forging', label: 'ef-steel-virgin' },
  { text: 'TMT structural steel bar Fe500D primary mill', label: 'ef-steel-virgin' },
  { text: 'Flat rolled HR steel strip coil mill finish', label: 'ef-steel-virgin' },
  { text: 'Prime mild steel square billet 100x100mm', label: 'ef-steel-virgin' },
  { text: 'Medium carbon forging steel ingot C45 grade', label: 'ef-steel-virgin' },
  { text: 'Steel wire rod SAE1018 primary blast furnace', label: 'ef-steel-virgin' },
  { text: 'Forging steel round bar EN8 heat treatable', label: 'ef-steel-virgin' },
  { text: 'MS angle channel beam structural iron steel', label: 'ef-steel-virgin' },

  // Recycled ferrous scrap / EAF steel (ef-steel-recycled)
  { text: 'Recycled ferrous scrap HMS 1 melting grade HSN 7204', label: 'ef-steel-recycled' },
  { text: 'Electric arc furnace recycled steel billet', label: 'ef-steel-recycled' },
  { text: 'CRCA steel bundle scrap remelting stock', label: 'ef-steel-recycled' },
  { text: 'Shredded iron scrap secondary steel feedstock', label: 'ef-steel-recycled' },
  { text: 'EAF green steel recycled content round bar', label: 'ef-steel-recycled' },
  { text: 'Mild steel turnings boring scrap recycled', label: 'ef-steel-recycled' },
  { text: 'Secondary steel scrap bundles foundry charge', label: 'ef-steel-recycled' },
  { text: 'Ferrous waste scrap remelt ingots 7204', label: 'ef-steel-recycled' },
  { text: 'Recycled billet low carbon electric furnace', label: 'ef-steel-recycled' },
  { text: 'Heavy melting steel scrap HMS recycled lot', label: 'ef-steel-recycled' },
  { text: 'Secondary EAF TMT bar recycled steel certified', label: 'ef-steel-recycled' },
  { text: 'Cast iron boring scrap remelting furnace feed', label: 'ef-steel-recycled' },
  { text: 'Pressed steel sheet scrap recycled bundles', label: 'ef-steel-recycled' },
  { text: 'Reclaimed alloy steel scrap feedstock lot', label: 'ef-steel-recycled' },
  { text: 'Recycled steel bar secondary route mill', label: 'ef-steel-recycled' },
  { text: 'Steel forging flash scrap recycled lot', label: 'ef-steel-recycled' },

  // Aluminium ingots & extrusions (ef-aluminium)
  { text: 'Aluminium alloy ingot ADC12 die casting HSN 7601', label: 'ef-aluminium' },
  { text: 'Primary aluminium EC grade ingot smelter', label: 'ef-aluminium' },
  { text: 'Extruded aluminium profile section 6061 T6 7604', label: 'ef-aluminium' },
  { text: 'Aluminium sheet coil 3003 mill finish', label: 'ef-aluminium' },
  { text: 'LM6 silicon aluminium casting ingot blocks', label: 'ef-aluminium' },
  { text: 'Anodized aluminium rod hollow bar extrusion', label: 'ef-aluminium' },
  { text: 'Aluminium billet 6063 forging stock', label: 'ef-aluminium' },
  { text: 'Pure aluminium wire rod electrical conductor', label: 'ef-aluminium' },
  { text: 'Die cast aluminium alloy ingot A356', label: 'ef-aluminium' },
  { text: 'Aluminium plate 5052 marine grade sheet', label: 'ef-aluminium' },
  { text: 'Extruded aluminium heat sink section 7604', label: 'ef-aluminium' },
  { text: 'Aluminium foundry ingot batch certificate', label: 'ef-aluminium' },
  { text: 'Aluminium foil industrial roll packaging grade', label: 'ef-aluminium' },
  { text: 'Alloy aluminium round bar 7075 machining', label: 'ef-aluminium' },
  { text: 'Cast aluminium ingot raw metal shipment', label: 'ef-aluminium' },
  { text: 'Aluminium extruded tube hollow pipe 6063', label: 'ef-aluminium' },

  // Corrugated cardboard packaging (ef-packaging)
  { text: '5 ply corrugated cardboard export box HSN 4819', label: 'ef-packaging' },
  { text: 'Heavy duty kraft paper carton master box', label: 'ef-packaging' },
  { text: 'Printed corrugated shipping carton 3 ply', label: 'ef-packaging' },
  { text: 'Brown kraft paperboard divider separator pads', label: 'ef-packaging' },
  { text: 'Corrugated roll cushioning sheet packaging', label: 'ef-packaging' },
  { text: '7 ply export packing carton heavy parts box', label: 'ef-packaging' },
  { text: 'Cardboard sleeve honeycomb packing tray 4819', label: 'ef-packaging' },
  { text: 'Kraft liner paper carton flaps die cut', label: 'ef-packaging' },
  { text: 'Corrugated paper box printed vendor logo', label: 'ef-packaging' },
  { text: 'Paperboard folding carton spare parts box', label: 'ef-packaging' },
  { text: 'Export grade corrugated box kraft board', label: 'ef-packaging' },
  { text: 'Double wall cardboard carton pallet box', label: 'ef-packaging' },
  { text: 'Brown kraft packaging box tape sealed lot', label: 'ef-packaging' },
  { text: 'Cardboard partition grid insert corrugated', label: 'ef-packaging' },
  { text: 'Corrugated master shipper box 150 GSM', label: 'ef-packaging' },
  { text: 'Recycled kraft carton corrugated paper 4819', label: 'ef-packaging' },

  // Industrial plastics / polymers (ef-plastic)
  { text: 'HDPE virgin polymer resin granules HSN 3901', label: 'ef-plastic' },
  { text: 'LDPE shrink wrap pallet stretch film roll', label: 'ef-plastic' },
  { text: 'Injection moulded polypropylene crate bin 3923', label: 'ef-plastic' },
  { text: 'Plastic polybag VCI anti rust packing bag', label: 'ef-plastic' },
  { text: 'HDPE industrial drum carboy container 200L', label: 'ef-plastic' },
  { text: 'Bubble wrap polyethylene protective roll', label: 'ef-plastic' },
  { text: 'PP strapping band coil plastic packaging', label: 'ef-plastic' },
  { text: 'ABS engineering polymer moulding granules', label: 'ef-plastic' },
  { text: 'PVC conduit sleeve plastic packaging film', label: 'ef-plastic' },
  { text: 'HDPE blow moulded bottle jar cap 3923', label: 'ef-plastic' },
  { text: 'Stretch film LLDPE pallet wrapping plastic', label: 'ef-plastic' },
  { text: 'Polyethylene foam sheet EPE packing pad', label: 'ef-plastic' },
  { text: 'Virgin polymer pellet resin bag 25kg', label: 'ef-plastic' },
  { text: 'Rigid plastic tray thermoformed component', label: 'ef-plastic' },
  { text: 'Polypropylene woven sack bag bulk pack', label: 'ef-plastic' },
  { text: 'Plastic closure cap liner HDPE resin 3901', label: 'ef-plastic' },

  // Lubricants, coolants & chemicals (ef-spend-chem)
  { text: 'Hydraulic cutting oil coolant drum HSN 2710', label: 'ef-spend-chem' },
  { text: 'Synthetic gear lubricant grease bucket 3403', label: 'ef-spend-chem' },
  { text: 'Water soluble CNC machining coolant oil', label: 'ef-spend-chem' },
  { text: 'Quenching heat treatment mineral oil barrel', label: 'ef-spend-chem' },
  { text: 'Rust preventive coating chemical solvent 3811', label: 'ef-spend-chem' },
  { text: 'Industrial compressor synthetic lubricant 20L', label: 'ef-spend-chem' },
  { text: 'Forging die release graphite lubricant emulsion', label: 'ef-spend-chem' },
  { text: 'Degreasing solvent cleaner chemical drum', label: 'ef-spend-chem' },
  { text: 'Spindle bearing lubricating oil ISO VG46', label: 'ef-spend-chem' },
  { text: 'Anti wear hydraulic fluid servo oil 2710', label: 'ef-spend-chem' },
  { text: 'Coolant additive biocide industrial chemical', label: 'ef-spend-chem' },
  { text: 'Engine gear grease extreme pressure 3403', label: 'ef-spend-chem' },
  { text: 'Acid pickling chemical inhibitor solution', label: 'ef-spend-chem' },
  { text: 'Paint thinner industrial epoxy solvent drum', label: 'ef-spend-chem' },
  { text: 'Machining neat cutting oil sulphurised', label: 'ef-spend-chem' },
  { text: 'Phosphate coating chemical bath additive', label: 'ef-spend-chem' },

  // Road freight / logistics (ef-freight-road)
  { text: 'Goods transport by road diesel truck SAC 9965', label: 'ef-freight-road' },
  { text: 'Freight charges Pune to Chennai 16T lorry', label: 'ef-freight-road' },
  { text: 'Inward raw material road transport trip bilty', label: 'ef-freight-road' },
  { text: 'FTL container truck logistics dispatch charges', label: 'ef-freight-road' },
  { text: 'Part load transport consignment LR freight', label: 'ef-freight-road' },
  { text: 'Highway diesel trailer haulage invoice 9965', label: 'ef-freight-road' },
  { text: 'Goods carriage freight handling transport bill', label: 'ef-freight-road' },
  { text: 'Outward finished goods road delivery freight', label: 'ef-freight-road' },
  { text: 'Interstate lorry transport tonne km charges', label: 'ef-freight-road' },
  { text: 'LTL courier cargo road freight shipment', label: 'ef-freight-road' },
  { text: 'Flatbed truck cartage transport charges', label: 'ef-freight-road' },
  { text: 'Logistics freight forwarding road haulage', label: 'ef-freight-road' },
  { text: 'Tata 1109 pickup local freight trip charges', label: 'ef-freight-road' },
  { text: 'Goods transport agency GTA road freight 9965', label: 'ef-freight-road' },
  { text: 'Container trailer movement dock freight bill', label: 'ef-freight-road' },
  { text: 'Tempo goods delivery transport trip charges', label: 'ef-freight-road' },

  // Grid Electricity (ef-cea-v22)
  { text: 'MSEDCL LT industrial electricity bill kWh units', label: 'ef-cea-v22' },
  { text: 'Monthly power energy charges power factor PF', label: 'ef-cea-v22' },
  { text: 'HT grid electricity consumption demand kVA', label: 'ef-cea-v22' },
  { text: 'BESCOM utility bill energy units consumed kWh', label: 'ef-cea-v22' },
  { text: 'TANGEDCO industrial power supply electricity', label: 'ef-cea-v22' },
  { text: 'Wheeling charges electricity meter reading kWh', label: 'ef-cea-v22' },
  { text: 'Mahavitaran energy bill kWh demand penalty', label: 'ef-cea-v22' },
  { text: 'Grid power consumption billing period units', label: 'ef-cea-v22' },
  { text: 'Adani electricity industrial tariff energy charge', label: 'ef-cea-v22' },
  { text: 'Factory utility electricity meter kVAh kWh bill', label: 'ef-cea-v22' },
  { text: 'TPDDL power supply monthly energy charges', label: 'ef-cea-v22' },
  { text: 'MGVCL GIDC factory electricity bill units', label: 'ef-cea-v22' },
  { text: 'Fixed demand charge electricity energy units', label: 'ef-cea-v22' },
  { text: 'Three phase industrial power meter reading', label: 'ef-cea-v22' },
  { text: 'DISCOM electricity bill kWh reactive power', label: 'ef-cea-v22' },
  { text: 'Power distribution energy bill units kWh', label: 'ef-cea-v22' },

  // Diesel fuel (ef-diesel)
  { text: 'High speed diesel HSD DG generator fuel litres', label: 'ef-diesel' },
  { text: 'BPCL industrial diesel supply bulk litres', label: 'ef-diesel' },
  { text: 'IOCL diesel fuel receipt DG backup tank', label: 'ef-diesel' },
  { text: 'HPCL high speed diesel fuel drum litres', label: 'ef-diesel' },
  { text: 'Diesel fuel forklift utility tank refill L', label: 'ef-diesel' },
  { text: 'BS6 diesel oil pump bill litres purchased', label: 'ef-diesel' },
  { text: 'Generator set diesel consumption invoice L', label: 'ef-diesel' },
  { text: 'Bulk HSD diesel tanker unloading litres', label: 'ef-diesel' },
  { text: 'Commercial diesel fuel receipt nozzle meter', label: 'ef-diesel' },
  { text: 'DG backup diesel fuel refill litres station', label: 'ef-diesel' },
  { text: 'Diesel oil burner industrial heating litres', label: 'ef-diesel' },
  { text: 'Truck fleet diesel fuel card bill litres', label: 'ef-diesel' },
  { text: 'High speed diesel pump slip litres HSD', label: 'ef-diesel' },
  { text: 'Diesel supply for standby genset litres', label: 'ef-diesel' },
  { text: 'Diesel fuel oil tank refill 500L batch', label: 'ef-diesel' },
  { text: 'Industrial genset diesel consumption receipt', label: 'ef-diesel' },

  // PNG natural gas (ef-png)
  { text: 'MNGL piped natural gas PNG SCM furnace bill', label: 'ef-png' },
  { text: 'Industrial natural gas consumption Sm3 SCM', label: 'ef-png' },
  { text: 'MGL city gas piped natural gas statement SCM', label: 'ef-png' },
  { text: 'Gujarat Gas PNG industrial heating SCM bill', label: 'ef-png' },
  { text: 'Natural gas pipeline burner fuel SCM meter', label: 'ef-png' },
  { text: 'GAIL industrial natural gas supply SCM', label: 'ef-png' },
  { text: 'PNG heat treatment furnace gas reading Sm3', label: 'ef-png' },
  { text: 'Piped natural gas utility monthly statement', label: 'ef-png' },
  { text: 'Industrial PNG gas MMBTU SCM consumption', label: 'ef-png' },
  { text: 'AGL city gas natural gas meter SCM', label: 'ef-png' },
  { text: 'IGL commercial piped natural gas bill SCM', label: 'ef-png' },
  { text: 'Natural gas boiler burner pipeline supply', label: 'ef-png' },
  { text: 'PNG flow meter standard cubic metre SCM', label: 'ef-png' },
  { text: 'Piped gas statement furnace consumption', label: 'ef-png' },
  { text: 'Compressed natural gas industrial supply SCM', label: 'ef-png' },
  { text: 'Monthly PNG gas bill industrial tariff', label: 'ef-png' },

  // Realistic noisy / ambiguous MSME invoice lines (to test generalization honestly)
  { text: 'Steel drum packing freight lot delivery', label: 'ef-packaging' },
  { text: 'Oil drum diesel engine maintenance stock', label: 'ef-spend-chem' },
  { text: 'Gas turbine power plant utility charges', label: 'ef-cea-v22' },
  { text: 'Aluminium scrap remelt foundry stock', label: 'ef-aluminium' },
  { text: 'MS steel scrap bar lot mixed batch', label: 'ef-steel-recycled' },
  { text: 'Plastic pallet stretch wrap lorry freight', label: 'ef-plastic' },
  { text: 'DG genset oil filter servicing bill', label: 'ef-spend-chem' },
  { text: 'Natural gas diesel dual fuel boiler bill', label: 'ef-png' },
  { text: 'Freight transport of steel coils 12T', label: 'ef-freight-road' },
  { text: 'Forging bar billet mill supply EN8', label: 'ef-steel-virgin' },
  { text: 'Cardboard plastic inner box packing set', label: 'ef-packaging' },
  { text: 'Generator diesel oil slip 200L tank', label: 'ef-diesel' },
];

const STOPWORDS = new Set([
  'by', 'for', 'and', 'the', 'of', 'to', 'in', 'a', 'an', 'on', 'with',
]);

function tokenize(text) {
  const cleaned = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  const tokens = [...cleaned];
  // Add word bigrams for stronger domain phrase matching
  for (let i = 0; i < cleaned.length - 1; i++) {
    tokens.push(`${cleaned[i]}_${cleaned[i + 1]}`);
  }
  return tokens;
}

// Seeded PRNG (mulberry32) for deterministic stratified 80/20 split
function mulberry32(seed) {
  let t = seed >>> 0;
  return function () {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const rng = mulberry32(42);
const byClass = new Map();
for (const row of DATASET) {
  if (!byClass.has(row.label)) byClass.set(row.label, []);
  byClass.get(row.label).push(row);
}

const trainSet = [];
const testSet = [];
for (const [label, rows] of byClass.entries()) {
  const copy = [...rows];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  const splitIdx = Math.floor(copy.length * 0.75); // 12 train, 4 test per class (120 / 40)
  trainSet.push(...copy.slice(0, splitIdx));
  testSet.push(...copy.slice(splitIdx));
}

// Build vocabulary & count frequencies
const classes = Array.from(byClass.keys()).sort();
const vocabSet = new Set();
const classDocCounts = {};
const classTokenCounts = {};
const classTotalTokens = {};

for (const c of classes) {
  classDocCounts[c] = 0;
  classTokenCounts[c] = {};
  classTotalTokens[c] = 0;
}

for (const row of trainSet) {
  classDocCounts[row.label] += 1;
  const toks = tokenize(row.text);
  for (const tok of toks) {
    vocabSet.add(tok);
    classTokenCounts[row.label][tok] = (classTokenCounts[row.label][tok] || 0) + 1;
    classTotalTokens[row.label] += 1;
  }
}

const vocab = Array.from(vocabSet).sort();
const vocabSize = vocab.length;
const alpha = 0.5; // Laplace smoothing

const logPrior = {};
const logLikelihood = {};
const defaultLogProb = {};

for (const c of classes) {
  logPrior[c] = Math.log(classDocCounts[c] / trainSet.length);
  const denom = classTotalTokens[c] + alpha * vocabSize;
  defaultLogProb[c] = Number(Math.log(alpha / denom).toFixed(6));
  logLikelihood[c] = {};
  for (const tok of Object.keys(classTokenCounts[c])) {
    logLikelihood[c][tok] = Number(
      Math.log((classTokenCounts[c][tok] + alpha) / denom).toFixed(6)
    );
  }
}

function predict(text) {
  const toks = tokenize(text);
  const scores = {};
  let maxLog = -Infinity;
  for (const c of classes) {
    let s = logPrior[c];
    for (const tok of toks) {
      if (vocabSet.has(tok)) {
        s += logLikelihood[c][tok] ?? defaultLogProb[c];
      }
    }
    scores[c] = s;
    if (s > maxLog) maxLog = s;
  }
  const exps = {};
  let sum = 0;
  for (const c of classes) {
    exps[c] = Math.exp(scores[c] - maxLog);
    sum += exps[c];
  }
  const ranked = classes
    .map((c) => ({ label: c, probability: exps[c] / sum }))
    .sort((a, b) => b.probability - a.probability);
  return ranked;
}

// Evaluate on held-out test set
let correct = 0;
const errors = [];
const perClass = {};
for (const c of classes) perClass[c] = { tp: 0, fp: 0, fn: 0 };

for (const row of testSet) {
  const top = predict(row.text)[0];
  if (top.label === row.label) {
    correct += 1;
    perClass[row.label].tp += 1;
  } else {
    perClass[row.label].fn += 1;
    perClass[top.label].fp += 1;
    errors.push({ text: row.text, actual: row.label, predicted: top.label, conf: Number((top.probability * 100).toFixed(1)) });
  }
}

const accuracy = Number(((correct / testSet.length) * 100).toFixed(1));
const macroF1 =
  classes.reduce((sum, c) => {
    const { tp, fp, fn } = perClass[c];
    const p = tp + fp === 0 ? 0 : tp / (tp + fp);
    const r = tp + fn === 0 ? 0 : tp / (tp + fn);
    const f1 = p + r === 0 ? 0 : (2 * p * r) / (p + r);
    return sum + f1;
  }, 0) / classes.length;

// Ensure folders exist
fs.mkdirSync(path.resolve('ml'), { recursive: true });
fs.mkdirSync(path.resolve('src/data'), { recursive: true });

fs.writeFileSync(
  path.resolve('ml/dataset_invoice_lines.json'),
  JSON.stringify(
    {
      description: 'SYNTHETIC Indian MSME invoice & utility bill line-item dataset for CarbonLens demo classifier.',
      isSynthetic: true,
      totalSamples: DATASET.length,
      classes,
      rows: DATASET,
    },
    null,
    2
  )
);

const modelArtifact = {
  modelName: 'CarbonLens Line-Item Naive Bayes Classifier',
  version: '1.0.0',
  algorithm: 'Multinomial Naive Bayes (word unigrams + bigrams, Laplace alpha=0.5)',
  isSynthetic: true,
  datasetSize: DATASET.length,
  trainCount: trainSet.length,
  testCount: testSet.length,
  correctOnTest: correct,
  testAccuracyPct: accuracy,
  macroF1Pct: Number((macroF1 * 100).toFixed(1)),
  lowConfidenceThresholdPct: 65,
  classes,
  vocab,
  logPrior,
  defaultLogProb,
  logLikelihood,
  trainedAt: new Date().toISOString().slice(0, 10),
  sampleErrors: errors.slice(0, 5),
};

fs.writeFileSync(
  path.resolve('src/data/lineItemModel.json'),
  JSON.stringify(modelArtifact, null, 2)
);

console.log(`Trained on ${trainSet.length} samples, evaluated on ${testSet.length} held-out SYNTHETIC samples.`);
console.log(`Vocabulary size: ${vocabSize} tokens (unigrams + bigrams)`);
console.log(`Test Accuracy: ${accuracy}% (${correct}/${testSet.length}) | Macro F1: ${(macroF1 * 100).toFixed(1)}%`);
if (errors.length > 0) {
  console.log('Sample test errors:', errors);
}
