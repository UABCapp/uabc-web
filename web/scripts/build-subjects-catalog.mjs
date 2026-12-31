#!/usr/bin/env node
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dataDir = join(root, "src", "data");

const SMALL_WORDS = new Set([
  "a", "al", "con", "de", "del", "e", "el", "en", "la", "las", "los", "o", "para", "por", "sin", "sobre", "u", "y",
]);

const LEGACY_CAMPUS = {
  sciences: new Set([
    "TRONCO COMUN DE CIENCIAS EXACTAS",
    "TRONCO COMUN DE CIENCIAS NATURALES",
    "BIOLOGO",
    "FISICO",
    "LICENCIADO EN CIENCIAS COMPUTACIONALES",
    "LICENCIADO EN MATEMATICAS APLICADAS",
    "Licenciatura en Ciencia de Datos",
  ]),
};

function readJson(name) {
  return JSON.parse(readFileSync(join(dataDir, name), "utf8"));
}

/** Compatible with pdfCourseKey / rankingIdentity in ranking-facets.ts */
export function normalizeSubjectKey(name) {
  return String(name ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/gi, "")
    .toLowerCase();
}

function collapseWhitespace(value) {
  return String(value ?? "").trim().replace(/\s+/g, " ").replace(/\s+0\s+VACANTE$/i, "");
}

function isAllCaps(value) {
  const letters = value.replace(/[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g, "");
  return letters.length >= 3 && letters === letters.toLocaleUpperCase("es-MX");
}

function titleCaseWord(word, index) {
  if (!word) return word;
  const lower = word.toLocaleLowerCase("es-MX");
  if (index > 0 && SMALL_WORDS.has(lower)) return lower;
  return lower.charAt(0).toLocaleUpperCase("es-MX") + lower.slice(1);
}

/** Title-case Spanish course names; preserve mixed-case accents when already present. */
export function normalizeDisplayName(raw) {
  const collapsed = collapseWhitespace(raw);
  if (!collapsed) return collapsed;
  if (!isAllCaps(collapsed) && /[a-záéíóúüñ]/.test(collapsed)) {
    return collapsed.replace(/\b([A-ZÁÉÍÓÚÜÑ]{2,})\b/g, (token) => {
      const lower = token.toLocaleLowerCase("es-MX");
      return lower.charAt(0).toLocaleUpperCase("es-MX") + lower.slice(1);
    });
  }
  return collapsed
    .split(/(\s+|[-/(),.:;])/u)
    .map((part, index, parts) => {
      if (/^\s+$/.test(part) || /^[-/(),.:;]$/.test(part)) return part;
      const wordIndex = parts.slice(0, index).filter((p) => /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(p)).length;
      return titleCaseWord(part, wordIndex);
    })
    .join("");
}

function preferName(current, candidate) {
  if (!candidate) return current;
  if (!current) return candidate;
  const currentAccent = /[áéíóúüñ]/i.test(current);
  const candidateAccent = /[áéíóúüñ]/i.test(candidate);
  if (candidateAccent && !currentAccent) return candidate;
  if (currentAccent && !candidateAccent) return current;
  if (isAllCaps(current) && !isAllCaps(candidate)) return candidate;
  if (!isAllCaps(current) && isAllCaps(candidate)) return current;
  if (candidate.length > current.length) return candidate;
  return current;
}

function parseCareerMeta(career) {
  const match = String(career).match(/^(.*?)\s*·\s*(.+)$/u);
  if (!match) return { career: career.trim(), campus: null };
  return { career: match[1].trim(), campus: match[2].trim() };
}

function addAlias(state, raw, subjectId) {
  const alias = collapseWhitespace(raw);
  if (!alias) return;
  const aliasKey = normalizeSubjectKey(alias);
  if (!aliasKey) return;
  const existingId = state.aliasMap.get(aliasKey);
  if (existingId && existingId !== subjectId) return;
  const existingEntry = state.aliases.find((row) => row.aliasKey === aliasKey && row.subjectId === subjectId);
  if (existingEntry) {
    // Prefer an accented / title-cased surface form for the same key.
    if (preferName(existingEntry.alias, alias) === alias) existingEntry.alias = alias;
    return;
  }
  state.aliasMap.set(aliasKey, subjectId);
  state.aliases.push({ alias, aliasKey, subjectId });
}

function ensureSubject(state, { clave, name, rawNames = [] }) {
  const claveKey = clave ? String(clave) : null;
  const display = name ? normalizeDisplayName(name) : null;
  const nameKey = display ? normalizeSubjectKey(display) : null;

  let subject = null;
  if (claveKey && state.byClave.has(claveKey)) {
    subject = state.byClave.get(claveKey);
  } else if (nameKey && state.byNameKey.has(nameKey)) {
    subject = state.byNameKey.get(nameKey);
    if (claveKey && !subject.clave) {
      subject.clave = claveKey;
      state.byClave.set(claveKey, subject);
    }
  }

  if (!subject) {
    const id = claveKey || nameKey;
    if (!id) return null;
    subject = {
      id,
      clave: claveKey,
      name: display || (claveKey ? `Materia ${claveKey}` : id),
      nameKey: nameKey || normalizeSubjectKey(claveKey ? `Materia ${claveKey}` : id),
    };
    state.subjects.push(subject);
    if (claveKey) state.byClave.set(claveKey, subject);
    if (subject.nameKey) state.byNameKey.set(subject.nameKey, subject);
  } else if (display) {
    subject.name = preferName(subject.name, display);
    const refreshed = normalizeSubjectKey(subject.name);
    if (refreshed && refreshed !== subject.nameKey) {
      state.byNameKey.delete(subject.nameKey);
      subject.nameKey = refreshed;
      state.byNameKey.set(refreshed, subject);
    }
  }

  for (const raw of [name, display, subject.name, ...rawNames].filter(Boolean)) {
    addAlias(state, raw, subject.id);
  }
  return subject;
}

function pushCareerSubject(state, entry) {
  const key = [
    entry.career,
    entry.campus ?? "",
    entry.faculty ?? "",
    entry.subjectId ?? "",
    entry.clave ?? "",
    entry.semester ?? "",
    entry.elective ? "1" : "0",
    entry.source,
  ].join("|");
  if (state.careerSeen.has(key)) return;
  state.careerSeen.add(key);
  state.careerSubjects.push(entry);
}

function ingestProgramRows(state, programs, { defaultFaculty = null, sourceFaculty = true } = {}) {
  for (const program of programs) {
    const campus = program.campus ?? null;
    const faculty = sourceFaculty ? (program.faculty ?? defaultFaculty) : defaultFaculty;
    const career = program.name;
    for (const row of program.rows ?? []) {
      const clave = row.clave ? String(row.clave) : null;
      const materia = collapseWhitespace(row.materia ?? "");
      if (!clave && !materia) continue;
      const subject = ensureSubject(state, { clave, name: materia || null, rawNames: [materia] });
      if (!subject) continue;
      pushCareerSubject(state, {
        career,
        campus,
        faculty,
        subjectId: subject.id,
        clave: subject.clave,
        semester: null,
        elective: /\boptativa\b/i.test(materia),
        source: "schedule",
      });
    }
  }
}

function ingestLegacyOferta(state, oferta) {
  const ensenada = new Set(oferta.carrerasEnsenada ?? [...LEGACY_CAMPUS.sciences]);
  for (const row of oferta.ofertas ?? []) {
    const careerKey = row.carrera;
    if (!careerKey || careerKey === "NIVELACION" || String(careerKey).startsWith("MAESTRIA")) continue;
    const campus = ensenada.has(careerKey) ? "Ensenada" : "Mexicali";
    const faculty = ensenada.has(careerKey) ? "Facultad de Ciencias" : "Facultad de Ingeniería";
    const clave = row.clave ? String(row.clave) : null;
    const materia = collapseWhitespace(row.materia ?? "");
    if (!clave && !materia) continue;
    const subject = ensureSubject(state, { clave, name: materia || null, rawNames: [materia] });
    if (!subject) continue;
    pushCareerSubject(state, {
      career: careerKey,
      campus,
      faculty,
      subjectId: subject.id,
      clave: subject.clave,
      semester: null,
      elective: /\boptativa\b/i.test(materia),
      source: "schedule",
    });
  }
}

function careerCore(value) {
  return normalizeSubjectKey(String(value ?? "").replace(/\u200b/g, "").split("·")[0] ?? value)
    .replace(/^(licenciaturaen|licenciatura|licenciadoen|licenciado)/, "")
    .replace(/^(ingenieroen|ingenieraen|ingenieriaen|ingenieria)/, "");
}

function facultyForCareer(campus, careerKey) {
  const offer = facultyOfferCache();
  const core = careerCore(careerKey);
  const campusName = campus === "Valle de las Palmas" ? "Tijuana" : campus;
  const hits = offer.filter((option) => {
    if (careerCore(option.career) !== core) return false;
    if (!campusName) return true;
    return option.campus === campusName;
  });
  const faculties = [...new Set(hits.map((option) => option.faculty))];
  return faculties.length === 1 ? faculties[0] : null;
}

let offerOptions = null;
function facultyOfferCache() {
  if (!offerOptions) offerOptions = readJson("uabc-academic-offer.json").options ?? [];
  return offerOptions;
}

function ingestCurricula(state, dataset, source) {
  const titlesByCareer = dataset.titlesByCareer ?? {};
  for (const [careerKey, courses] of Object.entries(dataset.byCareer ?? {})) {
    const { career, campus } = parseCareerMeta(careerKey);
    const titles = titlesByCareer[careerKey] ?? titlesByCareer[career] ?? {};
    const faculty = facultyForCareer(campus, careerKey);
    for (const [claveRaw, entry] of Object.entries(courses ?? {})) {
      const clave = String(claveRaw);
      const semester = typeof entry?.semester === "number" ? entry.semester : null;
      const elective = entry?.elective === true;
      const name = entry?.title || titles[clave] || null;
      let subject = state.byClave.get(clave) ?? null;
      if (!subject || name) {
        subject = ensureSubject(state, { clave, name });
      }
      pushCareerSubject(state, {
        career: careerKey,
        campus,
        faculty,
        subjectId: subject?.id ?? null,
        clave,
        semester,
        elective,
        source,
      });
    }
  }
  for (const [careerKey, named] of Object.entries(dataset.namedByCareer ?? {})) {
    const { campus } = parseCareerMeta(careerKey);
    const faculty = facultyForCareer(campus, careerKey);
    for (const row of named ?? []) {
      const title = collapseWhitespace(row?.title ?? "");
      if (!title) continue;
      const subject = ensureSubject(state, { clave: null, name: title, rawNames: [title] });
      if (!subject) continue;
      pushCareerSubject(state, {
        career: careerKey,
        campus,
        faculty,
        subjectId: subject.id,
        clave: subject.clave,
        semester: typeof row?.semester === "number" ? row.semester : null,
        elective: row?.elective === true,
        source,
      });
    }
  }
}

function main() {
  const state = {
    subjects: [],
    aliases: [],
    careerSubjects: [],
    byClave: new Map(),
    byNameKey: new Map(),
    aliasMap: new Map(),
    careerSeen: new Set(),
  };

  ingestLegacyOferta(state, readJson("oferta-2027-1.json"));
  ingestProgramRows(state, readJson("sciences-2027-1.json"));
  ingestProgramRows(state, readJson("recent-2027-1.json"));
  const medicalPrograms = readJson("medicine-nutrition-2027-1.json");
  const replacedMedicalPrograms = new Set(medicalPrograms.map((program) => `${program.campus}:${program.faculty}:${program.name}`));
  ingestProgramRows(state, readJson("additional-2027-1.json").filter((program) =>
    !replacedMedicalPrograms.has(`${program.campus}:${program.faculty}:${program.name}`)));
  ingestProgramRows(state, medicalPrograms);
  ingestProgramRows(state, readJson("sports-2027-1.json"));
  ingestProgramRows(state, readJson("design-2027-1.json"), {
    defaultFaculty: "Facultad de Ciencias de la Ingeniería y Tecnología, Valle de las Palmas",
  });
  ingestProgramRows(state, readJson("engineering-2027-1.json"), {
    defaultFaculty: null,
  });

  const uniqueCurricula = [...new Set([
    ...readdirSync(dataDir).filter((name) => name.includes("curricula") && name.endsWith(".json")),
    "cgfp-electives.json",
  ])].sort();

  for (const file of uniqueCurricula) {
    const dataset = readJson(file);
    if (!dataset?.byCareer) continue;
    const source = file === "cgfp-electives.json" ? "elective" : "curriculum";
    ingestCurricula(state, dataset, source);
  }

  state.subjects.sort((a, b) => a.name.localeCompare(b.name, "es") || String(a.clave ?? "").localeCompare(String(b.clave ?? "")));
  state.aliases.sort((a, b) => a.aliasKey.localeCompare(b.aliasKey) || a.alias.localeCompare(b.alias, "es"));
  state.careerSubjects.sort((a, b) =>
    a.career.localeCompare(b.career, "es")
    || String(a.clave ?? "").localeCompare(String(b.clave ?? ""))
    || a.source.localeCompare(b.source));

  const catalog = {
    generatedAt: new Date().toISOString(),
    subjects: state.subjects,
    aliases: state.aliases,
    careerSubjects: state.careerSubjects,
  };

  const outPath = join(dataDir, "subjects-catalog.json");
  writeFileSync(outPath, `${JSON.stringify(catalog)}\n`);

  const careers = new Set(state.careerSubjects.map((row) => row.career));
  const nameless = state.subjects.filter((s) => /^Materia \d+$/.test(s.name)).length;
  console.log(JSON.stringify({
    outPath,
    subjects: state.subjects.length,
    aliases: state.aliases.length,
    careerSubjects: state.careerSubjects.length,
    careers: careers.size,
    namelessSubjects: nameless,
    curriculaFiles: uniqueCurricula.filter((file) => {
      try { return Boolean(readJson(file)?.byCareer); } catch { return false; }
    }),
  }, null, 2));
}

main();
