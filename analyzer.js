// =============================================
//  ANALYZER.JS — Speech analysis engine
// =============================================

const FILLER_WORDS = [
  "uh","um","like","you know","basically","literally",
  "actually","so","well","right","okay","hmm",
  "kind of","sort of","i mean","just","anyway","whatever",
  "totally","honestly","obviously","clearly","essentially"
];

const RICH_VOCAB = [
  "furthermore","consequently","nevertheless","however",
  "therefore","specifically","particularly","essentially",
  "ultimately","significantly","effectively","efficiently",
  "systematically","comprehensively","fundamentally",
  "moreover","additionally","implement","utilize","leverage",
  "optimize","integrate","facilitate","demonstrate","elaborate",
  "precisely","thoroughly","strategically","analytically"
];

const TECH_KEYWORDS = {
  dsa:         ["algorithm","complexity","data structure","recursion","iteration","node","tree","graph","stack","queue","heap","hash","pointer","traversal","sort","search"],
  os:          ["process","thread","kernel","memory","scheduling","deadlock","semaphore","mutex","paging","virtual","interrupt","context","ipc","fork","daemon"],
  cn:          ["protocol","tcp","udp","network","packet","router","switch","ip","dns","http","bandwidth","latency","subnet","firewall","osi","ssl","tls"],
  dbms:        ["database","query","normalization","transaction","acid","index","join","schema","relation","sql","nosql","key","trigger","view","stored"],
  oops:        ["class","object","inheritance","polymorphism","encapsulation","abstraction","interface","method","constructor","pattern","solid","coupling","cohesion"],
  aiml:        ["model","training","accuracy","neural","classification","regression","overfitting","feature","dataset","gradient","epoch","loss","layer","activation"],
  datascience: ["data","analysis","visualization","statistics","distribution","correlation","feature","outlier","hypothesis","regression","cluster","pipeline","eda"],
  dbtools:     ["tableau","power bi","dashboard","dax","report","measure","filter","slicer","schema","refresh","query","model","calculated","kpi"],
  languages:   ["function","variable","loop","class","array","pointer","memory","compile","runtime","syntax","library","framework","async","exception"],
  general:     ["experience","skill","team","project","challenge","solution","goal","achieve","learn","grow","collaborate","deliver","manage","lead"],
  civil:       ["concrete","structure","foundation","load","beam","column","soil","stress","strain","survey","design","reinforcement","grade","factor"],
  mechanical:  ["stress","strain","thermodynamics","fluid","pressure","temperature","energy","efficiency","manufacturing","material","mechanism","torque"],
  electrical:  ["voltage","current","resistance","power","circuit","transformer","motor","frequency","phase","load","protection","relay","grounding"],
  electronics: ["transistor","amplifier","signal","frequency","mosfet","bjt","logic","adc","dac","pwm","filter","oscillator","microcontroller","protocol"]
};

const CONFIDENT_PHRASES = [
  "i have","i worked","i implemented","i built","i designed","i led",
  "i developed","definitely","certainly","absolutely","i am confident",
  "i know","my experience","i managed","i created","i solved"
];
const HESITANT_PHRASES = [
  "i think maybe","i guess","not sure","i don't know","probably",
  "i suppose","i'm not certain","i might","might be","could be maybe"
];

function analyzeAnswer(transcript, domain) {
  if (!transcript || transcript.trim().length < 3) return null;

  const text      = transcript.toLowerCase().trim();
  const words     = text.split(/\s+/).filter(w => w.length > 0);
  const wordCount = words.length;

  // --- Filler words ---
  let fillerCount = 0;
  const foundFillers = [];
  FILLER_WORDS.forEach(f => {
    const rx = new RegExp(`\\b${f}\\b`, "gi");
    const m  = transcript.match(rx);
    if (m) { fillerCount += m.length; foundFillers.push({ word: f, count: m.length }); }
  });
  const fillerPct = wordCount > 0 ? (fillerCount / wordCount) * 100 : 0;
  foundFillers.sort((a, b) => b.count - a.count);

  // --- Vocabulary richness ---
  const unique        = new Set(words.filter(w => w.length > 3));
  const richMatches   = RICH_VOCAB.filter(w => text.includes(w));
  const avgWordLen    = words.reduce((s, w) => s + w.length, 0) / Math.max(wordCount, 1);
  const typeTokenRatio = unique.size / Math.max(wordCount, 1);

  let vocabScore = 0;
  vocabScore += Math.min(typeTokenRatio * 100, 40);
  vocabScore += Math.min(richMatches.length * 7, 30);
  vocabScore += Math.min((avgWordLen - 3) * 5, 20);
  vocabScore += wordCount >= 40 ? 10 : (wordCount / 40) * 10;
  vocabScore  = Math.round(Math.max(0, Math.min(100, vocabScore)));

  const vocabLabel = vocabScore >= 75 ? "Excellent" : vocabScore >= 55 ? "Good" : vocabScore >= 35 ? "Average" : "Poor";

  // --- Technical keywords ---
  const domainKey  = domain in TECH_KEYWORDS ? domain : "general";
  const techKws    = TECH_KEYWORDS[domainKey];
  const techMatch  = techKws.filter(kw => text.includes(kw));
  const techScore  = Math.round(Math.min((techMatch.length / Math.max(techKws.length, 1)) * 100, 100));

  // --- Confidence ---
  const hesCount  = HESITANT_PHRASES.filter(p => text.includes(p)).length;
  const confCount = CONFIDENT_PHRASES.filter(p => text.includes(p)).length;
  let confScore   = 50 + confCount * 10 - hesCount * 9 - fillerPct * 1.2 + (wordCount >= 40 ? 8 : 0);
  confScore = Math.round(Math.max(0, Math.min(100, confScore)));
  const isConfident = confScore >= 50;

  // --- Fluency (anti-filler) ---
  const fluency = Math.round(Math.max(0, Math.min(100, 100 - fillerPct * 4)));

  // --- Selection chance ---
  let sel = (vocabScore * 0.25) + (techScore * 0.35) + (confScore * 0.25) + (fluency * 0.15);
  sel = Math.round(Math.max(0, Math.min(100, sel)));

  return {
    transcript, wordCount,
    confidence:  { isConfident, score: confScore, label: isConfident ? "Yes" : "No" },
    vocabulary:  { score: vocabScore, label: vocabLabel, richWords: richMatches },
    fluency:     { score: fluency },
    fillers:     { count: fillerCount, percentage: Math.round(fillerPct * 10) / 10, found: foundFillers.slice(0, 6) },
    selectionChance: sel,
    technical:   { score: techScore, matched: techMatch }
  };
}