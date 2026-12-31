import { faculties } from "./faculty-catalog";
import registry from "../data/uabc-academic-offer.json";
import legacy from "../data/oferta-2027-1.json";
import { describe, expect, it } from "vitest";
import { catalogMeta, programs, careers, coreForCareer, coursesForCareer, offeredGroupCount, overlaps, teachersForCourse, weekdays } from "./scheduler";
import { courseStageForCareer } from "./curriculum";

describe("catálogo 2027-1", () => {
  it("conserva los grupos, docentes y sesiones publicados por Medicina y Nutrición Mexicali", () => {
    const medicina = coursesForCareer("Medicina · Mexicali");
    const sexualidad = medicina.find((course) => course.clave === "47344");
    expect(medicina.length).toBeGreaterThan(60);
    expect(sexualidad?.bundles.map((bundle) => bundle.grupoPagina).sort()).toEqual(["41", "42", "43"]);
    expect(sexualidad?.bundles.find((bundle) => bundle.grupoPagina === "41")?.sessions).toContainEqual(
      { dia: "viernes", inicio: "11:00", fin: "14:00" },
    );
    expect(medicina.find((course) => course.clave === "12718")?.bundles.map((bundle) => bundle.grupoPagina)).toEqual(["226"]);

    const nutricion = coursesForCareer("Nutrición · Mexicali");
    const fundamentos = nutricion.find((course) => course.clave === "23580");
    expect(nutricion.length).toBeGreaterThan(45);
    expect(fundamentos?.bundles.some((bundle) => bundle.sessions.some((session) =>
      session.dia === "lunes" && session.inicio === "08:00" && session.fin === "10:00"))).toBe(true);
    expect(fundamentos?.bundles.some((bundle) => bundle.components.some((component) =>
      component.docente === "Dulce Anahí Bobadilla González"))).toBe(true);
  });

  it("incluye todas las sesiones de cada control de Pedagogía, aunque el PDF las separe por día", () => {
    const courses = coursesForCareer("Tronco común de Pedagogía · Mexicali");
    const digital = courses.find(course => course.clave === "41189");
    const group203 = digital?.bundles.find(bundle => bundle.grupoPagina === "203");
    expect(group203?.sessions).toEqual(expect.arrayContaining([
      { dia: "jueves", inicio: "16:00", fin: "17:00" },
      { dia: "jueves", inicio: "17:00", fin: "18:00" },
      { dia: "viernes", inicio: "16:00", fin: "18:00" },
    ]));
    expect(group203?.controls).toEqual(["97", "96"]);
    expect(digital?.bundles).toHaveLength(6);
  });

  it("mantiene juntas las sesiones de un control publicado en varias filas", () => {
    const course = coursesForCareer("Inteligencia de Negocios · Ensenada").find(c => c.clave === "39037");
    const groups = course?.bundles.filter(b => b.controls.includes("556")) ?? [];
    expect(groups.length).toBeGreaterThan(0);
    for (const group of groups) {
      expect(group.sessions).toEqual(expect.arrayContaining([
        { dia: "lunes", inicio: "07:00", fin: "09:00" },
        { dia: "martes", inicio: "08:00", fin: "09:00" },
      ]));
    }
  });

  it("ofrece todos los programas del ciclo, incluidos los troncos comunes", () => {
    expect(catalogMeta.period).toBe("2027-1");
    const visible = faculties.flatMap(f => f.items.map(i => i.key).filter(Boolean));
    expect(faculties).toHaveLength(42);
    expect(faculties.flatMap(f => f.items).length).toBeGreaterThanOrEqual(registry.options.length);
    const retiredChoices = legacy.carrerasEnsenada.filter(name => programs.includes(name));
    expect(new Set(visible).size).toBe(programs.length - retiredChoices.length);
    expect(visible).toHaveLength(programs.length - retiredChoices.length);
    for (const name of retiredChoices) expect(visible).not.toContain(name);
    for (const option of registry.options) {
      const school = faculties.find(f => f.campus === option.campus && f.faculty === option.faculty);
      const normalize = (s: string) => s.replace(/^Licenciatura en /, "").toLowerCase();
      expect(school?.items.filter(i => normalize(i.name) === normalize(option.career))).toHaveLength(1);
    }
    for (const name of visible) {
      expect(programs).toContain(name);
      const bundles = coursesForCareer(name).flatMap(course => course.bundles);
      expect(bundles.some(group => group.carrera === name)).toBe(true);
      const core = coreForCareer(name);
      expect(bundles.every(group => group.carrera === name || group.carrera === core)).toBe(true);
    }
    for (const core of programs.filter(name => name.startsWith("TRONCO COMUN"))) {
      const bundles = coursesForCareer(core).flatMap(course => course.bundles);
      expect(bundles.length).toBeGreaterThan(0);
      expect(bundles.every(bundle => bundle.carrera === core)).toBe(true);
    }
    expect(coursesForCareer("desconocida")).toEqual([]);
  });

  it("mezcla el tronco común al elegir una carrera de facultad", () => {
    const industrial = coursesForCareer("Ingeniería Industrial · Tijuana");
    expect(industrial.some(course => course.bundles.some(b =>
      b.carrera === "Tronco común (Área de Ingeniería) · Tijuana"))).toBe(true);
    expect(industrial.some(course => course.bundles.some(b =>
      b.carrera === "Ingeniería Industrial · Tijuana"))).toBe(true);

    const psicologia = coursesForCareer("Psicología · Ensenada");
    expect(psicologia.some(course => course.bundles.some(b =>
      b.carrera === "Tronco común de Ciencias Sociales · Ensenada"))).toBe(true);

    const quimica = coursesForCareer("Ingeniería Química · Tijuana");
    expect(quimica.some(course => course.bundles.some(b =>
      b.carrera === "Tronco común (Área de Ciencias Químicas) · Tijuana"))).toBe(true);

    const diseno = coursesForCareer("Diseño Gráfico · Valle de las Palmas");
    expect(diseno.some(course => course.bundles.some(b =>
      b.carrera === "Tronco común de Arquitectura y Diseño · Tijuana"))).toBe(true);
  });

  it("asocia el horario FPIE 2027-1 a Docencia de la Lengua y la Literatura", () => {
    const school = faculties.find(f => f.campus === "Mexicali" && f.faculty === "Facultad de Pedagogía e Innovación Educativa");
    const item = school?.items.find(i => i.name === "Licenciatura en Docencia de la Lengua y la Literatura");
    expect(item?.key).toBe("Licenciatura en Docencia de la Lengua y la Literatura · Mexicali");
    expect(coursesForCareer(item!.key).length).toBeGreaterThan(0);
  });

  it("incluye tronco común y carreras de los tres campus", () => {
    expect(careers.length).toBeGreaterThan(48);
    expect(new Set(careers).size).toBe(careers.length);
    for (const career of careers) {
      const options = coursesForCareer(career).flatMap(course => course.bundles);
      expect(options.some(b => b.carrera === career)).toBe(true);
      if (career === "BIOLOGO" || career === "FISICO") {
        expect(options.every(b => b.carrera === career || b.carrera.endsWith(
          career === "BIOLOGO" ? "CIENCIAS NATURALES" : "CIENCIAS EXACTAS"))).toBe(true);
      }
    }
    const catalog = coursesForCareer("INGENIERO EN COMPUTACION");
    expect(catalog.length).toBeGreaterThan(20);
    expect(catalog.some((course) => course.bundles.some((option) => option.carrera.includes("TRONCO COMUN")))).toBe(true);
    expect(catalog.every((course) => course.bundles.every((option) => option.sessions.length > 0))).toBe(true);
    for (const career of careers) {
      for (const course of coursesForCareer(career)) {
        for (const option of course.bundles) {
          expect(option.sessions.every((session) => weekdays.includes(session.dia))).toBe(true);
        }
      }
    }
  });

  it("acepta clases consecutivas y detecta traslapes", () => {
    const first = { dia: "lunes" as const, inicio: "08:00", fin: "09:00" };
    expect(overlaps(first, { dia: "lunes", inicio: "09:00", fin: "10:00" })).toBe(false);
    expect(overlaps(first, { dia: "lunes", inicio: "08:59", fin: "10:00" })).toBe(true);
  });

  it("cuenta grupos únicos por materia y por docente", () => {
    const course = coursesForCareer("INGENIERO CIVIL").find((candidate) =>
      candidate.bundles.some((bundle) => bundle.components.some((component) => component.docente.trim())))!;
    const withDuplicate = { ...course, bundles: [...course.bundles, course.bundles[0]] };
    expect(offeredGroupCount(withDuplicate)).toBe(offeredGroupCount(course));
    expect(teachersForCourse(withDuplicate)).toEqual(teachersForCourse(course));
    expect(teachersForCourse(course).every((teacher) => teacher.groupCount <= offeredGroupCount(course))).toBe(true);
  });

  it("no duplica docentes por tildes o diferencias de escritura", () => {
    const course = coursesForCareer("INGENIERO CIVIL").find((candidate) =>
      candidate.bundles.some((bundle) => bundle.components.some((component) => component.docente.trim())))!;
    const bundle = course.bundles.find((candidate) => candidate.components.some((component) => component.docente.trim()))!;
    const variant = { ...bundle, components: bundle.components.map((component) => ({
      ...component, docente: component.docente.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(),
    })) };
    const original = teachersForCourse({ ...course, bundles: [bundle] });
    const repeated = teachersForCourse({ ...course, bundles: [bundle, variant] });
    expect(repeated).toEqual(original);
  });

  it("agrupa las materias ofertadas con el plan oficial de su carrera", () => {
    const civil = coursesForCareer("INGENIERO CIVIL");
    const civilByKey = (key: string) => civil.find((course) => course.clave === key)!;
    expect(courseStageForCareer("INGENIERO CIVIL", civilByKey("33523"))).toBe("basica");
    expect(courseStageForCareer("INGENIERO CIVIL", civilByKey("36024"))).toBe("disciplinaria");
    expect(courseStageForCareer("INGENIERO CIVIL", civilByKey("33560"))).toBe("terminal");
    expect(courseStageForCareer("INGENIERO CIVIL", civilByKey("22472"))).toBe("sin-confirmar");

    const computing = coursesForCareer("INGENIERO EN COMPUTACION");
    const circuits = computing.find((course) => course.materia === "Circuitos Digitales")!;
    expect(courseStageForCareer("INGENIERO EN COMPUTACION", circuits)).toBe("disciplinaria");
    const python = computing.find((course) => course.clave === "36305")!;
    expect(courseStageForCareer("INGENIERO EN COMPUTACION", python)).toBe("sin-confirmar");
  });
});
