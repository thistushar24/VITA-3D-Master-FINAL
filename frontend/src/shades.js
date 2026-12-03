// VITA Dental Shade Guide & Bleaching System for Dental Smile Simulators
// Standardized CIE / sRGB approximations of clinical dental shade guides:
// 1. VITA Bleachedguide 3D-Master (Whitening / Bleach shades)
// 2. VITA Classical A1-D4
// 3. VITA Toothguide 3D-Master

export const VITA_SHADES = [
  // Bleach / Whitening Shades
  { id: 'BL1', name: 'Bleach 1 (Hollywood White)', category: 'Bleach', hex: '#FAF8F3', rgb: [250, 248, 243] },
  { id: 'BL2', name: 'Bleach 2 (Super White)', category: 'Bleach', hex: '#F5F2EA', rgb: [245, 242, 234] },
  { id: 'BL3', name: 'Bleach 3 (Natural White)', category: 'Bleach', hex: '#EFECE0', rgb: [239, 236, 224] },
  { id: 'BL4', name: 'Bleach 4 (Soft Bleach)', category: 'Bleach', hex: '#E9E4D4', rgb: [233, 228, 212] },

  // VITA Classical Shades
  { id: 'B1', name: 'VITA B1 (Lightest Natural)', category: 'Classical', hex: '#F0E9D5', rgb: [240, 233, 213] },
  { id: 'A1', name: 'VITA A1 (Light Reddish-Brownish)', category: 'Classical', hex: '#EAE0CA', rgb: [234, 224, 202] },
  { id: 'B2', name: 'VITA B2 (Light Yellowish)', category: 'Classical', hex: '#E4D7BD', rgb: [228, 215, 189] },
  { id: 'A2', name: 'VITA A2 (Standard Natural Enamel)', category: 'Classical', hex: '#DECFAE', rgb: [222, 207, 174] },
  { id: 'D2', name: 'VITA D2 (Reddish-Greyish)', category: 'Classical', hex: '#D4C4A8', rgb: [212, 196, 168] },
  { id: 'A3', name: 'VITA A3 (Medium Warm Enamel)', category: 'Classical', hex: '#D7C49F', rgb: [215, 196, 159] },
  { id: 'C1', name: 'VITA C1 (Greyish Enamel)', category: 'Classical', hex: '#DDD3BF', rgb: [221, 211, 191] },
  { id: 'A3.5', name: 'VITA A3.5 (Darker Mature Enamel)', category: 'Classical', hex: '#CBB38B', rgb: [203, 179, 139] },

  // VITA 3D-Master System
  { id: '1M1', name: 'VITA 3D 1M1 (High Value, Neutral)', category: '3D-Master', hex: '#F2EDE0', rgb: [242, 237, 224] },
  { id: '2M1', name: 'VITA 3D 2M1 (Medium-High Value)', category: '3D-Master', hex: '#EDE4D2', rgb: [237, 228, 210] },
  { id: '2M2', name: 'VITA 3D 2M2 (Standard Natural)', category: '3D-Master', hex: '#E7DCBF', rgb: [231, 220, 191] },
  { id: '3M2', name: 'VITA 3D 3M2 (Medium Value, Natural)', category: '3D-Master', hex: '#DFCDA6', rgb: [223, 205, 166] },
  { id: '4M2', name: 'VITA 3D 4M2 (Warm Chroma)', category: '3D-Master', hex: '#D3BD91', rgb: [211, 189, 145] },
]

export const DEFAULT_SHADE = VITA_SHADES[5] // A1 (#EAE0CA)

export function hexToRgb(hex) {
  const clean = hex.replace('#', '')
  const num = parseInt(clean, 16)
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255]
}

export function rgbToHex([r, g, b]) {
  const toH = (c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0')
  return `#${toH(r)}${toH(g)}${toH(b)}`
}

export function adjustBrightness(rgb, factor) {
  // factor: -0.5 to +0.5
  return rgb.map((c) => Math.max(0, Math.min(255, Math.round(c + factor * 255))))
}
