// voices.js: the ten voices of the model. All of them are made up: they are nobody's. gain is what brings each to the same
// loudness (-19 LUFS, as spoken word is published in one channel), measured on a text of 16 seconds; sign is the shape of
// its own sound where it says its name (samples/), nine bars from 1 to 9, which is how the page tells them apart.
export const VOICES = [
  { id: 's057b', name: 'Kenzie', about: 'Bright and quick, for good news', accent: 'American', gain: 0.9, sign: '897474645' },
  { id: 'm3', name: 'Owen', about: 'Young and friendly, a host', accent: 'American', gain: 1.0, sign: '974742129' },
  { id: 'd03', name: 'Amy', about: 'Crisp, reads the news', accent: 'British', gain: -0.7, sign: '987316875' },
  { id: 'd13', name: 'Jack', about: 'Calm, an evening broadcast', accent: 'British', gain: -0.1, sign: '986526742' },
  { id: 'f06', name: 'Simone', about: 'Deep and sure of herself', accent: 'American', gain: 0.7, sign: '867631169' },
  { id: 'x328', name: 'Earl', about: 'Warm and in no hurry', accent: 'American', gain: 2.0, sign: '628965554' },
  { id: 'h013f', name: 'Magnus', about: 'Deep and dramatic, a film trailer', accent: 'American', gain: 2.0, sign: '987452129' },
  { id: 'w165', name: 'Frankie', about: 'Dry, a detective’s partner', accent: 'American', gain: 1.2, sign: '967531118' },
  { id: 'w602', name: 'Darlene', about: 'Low and rough, has seen it all', accent: 'American', gain: 1.6, sign: '976621179' },
  { id: 't071', name: 'Toby', about: 'Cheeky, up to something', accent: 'American', gain: 2.2, sign: '758411179' },
]

// voiceOf finds a voice by its name, in any case.
export const voiceOf = (name) => VOICES.find((voice) => voice.name.toLowerCase() === String(name).trim().toLowerCase()) ?? null
export const voiceById = (id) => VOICES.find((voice) => voice.id === id) ?? null
export const sampleOf = ({ name }) => `./samples/${name.toLowerCase()}.ogg`
