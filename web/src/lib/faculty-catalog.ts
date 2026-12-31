import additional from "../data/additional-2027-1.json";
import recent from "../data/recent-2027-1.json";
import sciences from "../data/sciences-2027-1.json";
import sports from "../data/sports-2027-1.json";
import design from "../data/design-2027-1.json";
import medicineNutrition from "../data/medicine-nutrition-2027-1.json";
import registry from "../data/uabc-academic-offer.json";
import legacy from "../data/oferta-2027-1.json";
import { gridPrograms } from "./engineering-catalog";
import { careerName } from "./career-names";
import { cleanTeacherName } from "./teacher-names";
import type { Offering } from "./scheduler";

/** Map a career to its published tronco común key so schedules merge both offerings. */
export function resolveImportedCore(campus: string, faculty: string, name: string, key: string): string {
  if (/^Tronco común/i.test(name) || /^TRONCO COMUN/i.test(name)) return key;

  if (faculty === "Facultad de Ciencias") {
    return name.startsWith("Biología")
      ? "Tronco común de Ciencias Naturales · Ensenada"
      : "Tronco común de Ciencias Exactas · Ensenada";
  }

  if (faculty === "Facultad de Pedagogía e Innovación Educativa") {
    return "Tronco común de Pedagogía · Mexicali";
  }

  if (faculty === "Facultad de Ciencias Administrativas y Sociales") {
    if (/Administración de Empresas|Contaduría|Inteligencia de Negocios/i.test(name)) {
      return "Tronco común de Ciencias Administrativas · Ensenada";
    }
    return "Tronco común de Ciencias Sociales · Ensenada";
  }

  if (faculty === "Facultad de Ciencias Humanas") {
    return "Tronco común de Ciencias Sociales · Mexicali";
  }

  if (faculty === "Facultad de Ciencias Químicas e Ingeniería") {
    if (/Química|Químico/i.test(name)) {
      return "Tronco común (Área de Ciencias Químicas) · Tijuana";
    }
    return "Tronco común (Área de Ingeniería) · Tijuana";
  }

  if (/Arquitectura|Diseño Gráfico|Diseño Industrial/i.test(name) && campus === "Tijuana") {
    return "Tronco común de Arquitectura y Diseño · Tijuana";
  }

  return key;
}

const mergedExtra = new Map<string, { campus: string; faculty: string; name: string; rows: (typeof additional[number]["rows"][number])[]; urls: string[] }>();
const replacedMedicalPrograms = new Set(medicineNutrition.map((program) => `${program.campus}:${program.faculty}:${program.name}`));
for (const program of [...additional.filter((program) => !replacedMedicalPrograms.has(`${program.campus}:${program.faculty}:${program.name}`)), ...recent, ...sciences, ...sports, ...medicineNutrition]) {
  const id = `${program.campus}:${program.faculty}:${program.name}`;
  const previous = mergedExtra.get(id);
  if (previous) {
    previous.rows.push(...program.rows);
    previous.urls.push(...program.urls);
  } else {
    mergedExtra.set(id, { ...program, rows: [...program.rows], urls: [...program.urls] });
  }
}
const extra = [...mergedExtra.values()].map(({ campus, faculty, name, rows, urls }) => {
  const key = `${name} · ${campus}`;
  const offerings = rows.map((row): Offering => ({
    ...row, carrera: key, plan: "plan" in row && typeof row.plan === "string" ? row.plan : "", capacidad: null, salon: null,
    id: `${key}-${row.grupoPagina}-${row.control}-${row.clave}-${row.tipo}`,
    docente: cleanTeacherName(row.docente ?? ""),
    tipo: row.tipo as Offering["tipo"], sesiones: row.sesiones as Offering["sesiones"],
  }));
  return { campus, faculty, key, name, urls, offerings, core: resolveImportedCore(campus, faculty, name, key) };
});

export const importedPrograms = [
  ...extra,
  ...design.map(program => {
    const site = "Valle de las Palmas";
    const key = `${program.name} · ${site}`;
    const offerings: Offering[] = program.rows.map(row => {
      const id = `${site}-${row.grupoPagina}-${row.clave}`;
      return { ...row, id, carrera: key, plan: "", control: id, tipo: "C",
        capacidad: null, salon: null,
        docente: cleanTeacherName("docente" in row ? String(row.docente ?? "") : ""),
        sesiones: row.sesiones as Offering["sesiones"] };
    });
    const faculty = "Facultad de Ciencias de la Ingeniería y Tecnología, Valle de las Palmas";
    return { campus: "Tijuana", faculty, key, name: program.name, urls: [program.url], offerings,
      core: resolveImportedCore("Tijuana", faculty, program.name, key) };
  }),
  ...gridPrograms.map(p => ({
    ...p, urls: [p.url],
    campus: p.site === "Ensenada" ? "Ensenada" : "Tijuana",
    faculty: p.site === "Ensenada" ? "Facultad de Ingeniería, Arquitectura y Diseño"
      : "Facultad de Ciencias de la Ingeniería y Tecnología, Valle de las Palmas",
  })),
];
export const importedByKey = new Map(importedPrograms.map(p => [p.key, p]));
export const legacyPrograms = legacy.carreras.filter(name => name !== "NIVELACION" && !name.startsWith("MAESTRIA"));
const choices = [...importedPrograms, ...legacyPrograms.filter(key => !legacy.carrerasEnsenada.includes(key)).map(key => {
  const sciences = legacy.carrerasEnsenada.includes(key);
  return {
    key, name: careerName(key), campus: sciences ? "Ensenada" : "Mexicali",
    faculty: sciences ? "Facultad de Ciencias" : "Facultad de Ingeniería",
  };
})];
const normalize = (name: string) => name.replace(/^Licenciatura en /, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const campuses = [...new Set(registry.options.map(o => o.campus))];
export const faculties = campuses.flatMap(campus => {
  const options = registry.options.filter(o => o.campus === campus);
  return [...new Set(options.map(o => o.faculty))].map(faculty => {
    const available = choices.filter(o => o.campus === campus && o.faculty === faculty);
    const pending = options.filter(o => o.faculty === faculty &&
      !available.some(p => normalize(p.name) === normalize(o.career)));
    return { campus, faculty, items: [
      ...available.map(({ key, name }) => ({ key, name })),
      ...pending.map(o => ({ key: "", name: o.career })),
    ].sort((a,b) => a.name.localeCompare(b.name, "es")) };
  });
});
