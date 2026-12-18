// Exact OKLCH -> linear sRGB -> WCAG 2.1 contrast ratio verifier for OrbitGuard Light & Dark palettes
function oklchToLinearSrgb(L, C, Hdeg) {
  const h = (Hdeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);

  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  const r = +4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
  return [r, g, bl];
}

function inGamut([r, g, b]) {
  return r >= -0.001 && r <= 1.001 && g >= -0.001 && g <= 1.001 && b >= -0.001 && b <= 1.001;
}

function clamp([r, g, b]) {
  return [
    Math.min(1, Math.max(0, r)),
    Math.min(1, Math.max(0, g)),
    Math.min(1, Math.max(0, b)),
  ];
}

function luminance(rgb) {
  const [r, g, b] = clamp(rgb);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(c1, c2) {
  const l1 = luminance(oklchToLinearSrgb(...c1));
  const l2 = luminance(oklchToLinearSrgb(...c2));
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

const THEMES = {
  light: {
    "bg-page": [0.985, 0.004, 250],
    "bg-surface": [1.0, 0, 0],
    "bg-sunken": [0.962, 0.006, 250],
    "bg-rail": [0.21, 0.048, 252],
    "bg-rail-well": [0.162, 0.04, 252],
    "text-primary": [0.175, 0.02, 250],
    "text-secondary": [0.405, 0.018, 250],
    "text-muted": [0.495, 0.016, 250],
    "text-inverse": [0.985, 0.004, 250],
    "text-inverse-muted": [0.79, 0.018, 250],
    "text-on-accent": [0.99, 0, 0],
    "accent-subtle": [0.962, 0.018, 252],
    "accent-subtle-hover": [0.925, 0.035, 252],
    "accent-solid": [0.46, 0.132, 252],
    "accent-text": [0.39, 0.115, 252],
    "success-subtle": [0.962, 0.024, 156],
    "success-solid": [0.45, 0.105, 156],
    "success-text": [0.355, 0.082, 156],
    "warning-subtle": [0.962, 0.022, 78],
    "warning-text": [0.395, 0.086, 62],
    "danger-subtle": [0.958, 0.015, 25],
    "danger-solid": [0.475, 0.182, 25],
    "danger-text": [0.385, 0.158, 25],
  },
  dark: {
    "bg-page": [0.145, 0.016, 252],
    "bg-surface": [0.195, 0.018, 252],
    "bg-sunken": [0.162, 0.016, 252],
    "bg-rail": [0.125, 0.022, 252],
    "bg-rail-well": [0.182, 0.024, 252],
    "text-primary": [0.945, 0.008, 250],
    "text-secondary": [0.785, 0.014, 250],
    "text-muted": [0.685, 0.016, 250],
    "text-inverse": [0.965, 0.006, 250],
    "text-inverse-muted": [0.78, 0.016, 250],
    "text-on-accent": [0.99, 0, 0],
    "accent-subtle": [0.24, 0.042, 252],
    "accent-subtle-hover": [0.285, 0.052, 252],
    "accent-solid": [0.51, 0.14, 252],
    "accent-text": [0.805, 0.095, 252],
    "success-subtle": [0.23, 0.04, 156],
    "success-solid": [0.46, 0.105, 156],
    "success-text": [0.805, 0.10, 156],
    "warning-subtle": [0.24, 0.042, 74],
    "warning-text": [0.835, 0.105, 78],
    "danger-subtle": [0.235, 0.046, 25],
    "danger-solid": [0.49, 0.175, 25],
    "danger-text": [0.81, 0.105, 25],
  },
};

const PAIRS = [
  ["text-primary", "bg-page", 4.5],
  ["text-primary", "bg-surface", 4.5],
  ["text-secondary", "bg-surface", 4.5],
  ["text-secondary", "bg-sunken", 4.5],
  ["text-muted", "bg-surface", 4.5],
  ["text-muted", "bg-sunken", 4.5],
  ["text-inverse", "bg-rail", 4.5],
  ["text-inverse-muted", "bg-rail", 4.5],
  ["text-inverse-muted", "bg-rail-well", 4.5],
  ["text-on-accent", "accent-solid", 4.5],
  ["accent-text", "accent-subtle", 4.5],
  ["accent-text", "accent-subtle-hover", 4.5],
  ["accent-text", "bg-surface", 4.5],
  ["text-on-accent", "success-solid", 4.5],
  ["success-text", "success-subtle", 4.5],
  ["success-text", "bg-surface", 4.5],
  ["warning-text", "warning-subtle", 4.5],
  ["warning-text", "bg-surface", 4.5],
  ["text-on-accent", "danger-solid", 4.5],
  ["danger-text", "danger-subtle", 4.5],
  ["danger-text", "bg-surface", 4.5],
];

let failed = false;

for (const [themeName, TOKENS] of Object.entries(THEMES)) {
  console.log(`\n=== [${themeName.toUpperCase()}] GAMUT CHECK (sRGB) ===`);
  let gamutFailed = false;
  for (const [name, val] of Object.entries(TOKENS)) {
    const rgb = oklchToLinearSrgb(...val);
    if (!inGamut(rgb)) {
      console.log(`OUT_OF_GAMUT (${themeName}): ${name} -> ${rgb.map((x) => x.toFixed(3)).join(",")}`);
      failed = true;
      gamutFailed = true;
    }
  }
  if (!gamutFailed) {
    console.log(`ALL ${Object.keys(TOKENS).length} ${themeName.toUpperCase()} TOKENS IN sRGB GAMUT`);
  }

  console.log(`=== [${themeName.toUpperCase()}] WCAG 2.1 CONTRAST PAIRS ===`);
  for (const [fg, bg, min] of PAIRS) {
    const ratio = contrastRatio(TOKENS[fg], TOKENS[bg]);
    const status = ratio >= min ? "PASS" : "FAIL";
    if (ratio < min) failed = true;
    console.log(`${status}  [${themeName}] ${fg} on ${bg}: ${ratio.toFixed(2)}:1 (min ${min}:1)`);
  }
}

if (failed) process.exit(1);
