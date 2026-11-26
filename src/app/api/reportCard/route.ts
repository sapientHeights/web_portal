import { NextRequest, NextResponse } from "next/server";
import {
  TERM_OPTIONS,
  EXAM_TYPE_OPTIONS,
  SINGLE_MARK_EXAM_TYPE,
} from "@/lib/examConstants";
import { StudentAllDBData } from "@/types/student";
import fs from "fs/promises";
import path from "path";
import sharp from "sharp";
import type { Browser, Page } from "puppeteer-core";

// ─── Types ────────────────────────────────────────────────────────────────────

interface SubjectMarks {
  subject: string;
  maxMarks: {
    term1: number;
    term2: number;
    term3: number;
  };
  obtained: {
    term1: number;
    term2: number;
    term3: number;
  };
}

interface CoScholastic {
  gk: string;
  artCraft: string;
  height: string;
  workEducation: string;
  attendance: string;
  discipline: string;
  weight: string;
  thinkingSkills: string;
}

interface Student {
  id: string;
  name: string;
  motherName: string;
  fatherName: string;
  address: string;
  dob: string;
  classLabel: string;
  session: string;
  photoUrl: string;
  subjects: SubjectMarks[];
  coScholastic: CoScholastic;
  remark: string;
  schoolReopenDate: string;
}

// Raw term sheet row shape
interface StudentTermSheet {
  sId: string;
  studentName: string;
  motherName: string;
  fatherName: string;
  address: string;
  curClass: string;
  dob: string;
  examId: string;
  examName: string;
  subjectId: string;
  examType: string;
  maxMarks: string;
  marks: string | null;
  att: string | null;
}

// Result of getReportCardsData.php
interface ReportCardsApiResult {
  termSheetData: StudentTermSheet[];
  subjects: string[];
}

// Per-student extra data
interface StudentExtraData {
  height: string;
  weight: string;
  workEducation: string;
  attendance: string;
  discipline: string;
  thinkingSkill: string;
  remark: string;
}

interface ReportCardRequestBody {
  sessionId: string;
  classId: string;
  extraData: Record<string, StudentExtraData>;
  schoolReopenDate?: string;
  students?: StudentAllDBData[];
}

// Subjects shown in the co-scholastic section (as a single grade),
// so they must not also appear as rows in the marks table.
const CO_SCHOLASTIC_SUBJECTS = ["GK", "Art"];

// ─── Grade helper ─────────────────────────────────────────────────────────────

function getGrade(percentage: number): string {
  if (percentage >= 91) return "A1";
  if (percentage >= 81) return "A2";
  if (percentage >= 71) return "B1";
  if (percentage >= 61) return "B2";
  if (percentage >= 51) return "C1";
  if (percentage >= 41) return "C2";
  if (percentage >= 33) return "D";
  return "E";
}

// ─── Date helper ──────────────────────────────────────────────────────────────

function formatDate(value: string): string {
  if (!value) return "";

  // Take just the date part, in case it arrives as "2020-08-04 00:00:00" or ISO
  const match = value.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return value; // unknown format: show it unchanged

  const [, year, month, day] = match;
  return `${day}/${month}/${year}`;
}

// ─── Load Sapient Logo ────────────────────────────────────────────────────────

async function getSapientLogoDataUrl(): Promise<string> {
  const logoPath = path.join(
    process.cwd(),
    "public",
    "sapient-logo-report.jpg"
  );

  const logoBuffer = await fs.readFile(logoPath);

  return `data:image/png;base64,${logoBuffer.toString(
    "base64"
  )}`;
}

// ─── Student Image ────────────────────────────────────────────────────────

async function fetchPhotoDataUrl(url: string): Promise<string> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const input = Buffer.from(await res.arrayBuffer());

      // 80px box printed at ~2x for sharpness
      const resized = await sharp(input)
        .rotate() // respect phone EXIF orientation
        .resize(250, 300, { fit: "cover", position: "top" })
        .jpeg({ quality: 85 })
        .toBuffer();

      return `data:image/jpeg;base64,${resized.toString("base64")}`;
    } catch (err) {
      if (attempt === 2) {
        console.warn("Photo failed after 3 tries:", url, err);
        return "";
      }
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  return "";
}

// ─── SVG Bar Chart ────────────────────────────────────────────────────────────

function buildBarChart(student: Student): string {
  const subjects = student.subjects.map((s) =>
    s.subject.length > 8 ? s.subject.substring(0, 8) : s.subject
  );

  const t1 = student.subjects.map((s) => s.obtained.term1);
  const t2 = student.subjects.map((s) => s.obtained.term2);
  const t3 = student.subjects.map((s) => s.obtained.term3);

  const chartW = 320;
  const chartH = 165;

  const padL = 28;
  const padB = 22;
  const padT = 16;
  const padR = 8;

  const plotW = chartW - padL - padR;
  const plotH = chartH - padB - padT;

  const n = subjects.length;

  const groupW = n > 0 ? plotW / n : plotW;
  const barW = groupW * 0.22;
  const gap = groupW * 0.09;

  const yLines = [0, 20, 40, 60, 80, 100];

  const gridLines = yLines
    .map((v) => {
      const y = padT + plotH - (v / 100) * plotH;

      return `
        <line
          x1="${padL}"
          y1="${y}"
          x2="${chartW - padR}"
          y2="${y}"
          stroke="#e8e8e8"
          stroke-width="0.5"
        />

        <text
          x="${padL - 4}"
          y="${y + 3}"
          font-size="7"
          fill="#888"
          text-anchor="end"
        >
          ${v}
        </text>
      `;
    })
    .join("");

  // const colors = ["#2563eb", "#dc2626", "#16a34a"];
  const colors = ["#1f3a5f", "#8e2a2a", "#c9a227"];

  const bars = subjects
    .map((subj, i) => {
      const gx = padL + i * groupW + gap;

      const vals = [t1[i], t2[i], t3[i]];

      const subjBars = vals
        .map((val, j) => {
          const safeVal = Math.max(0, Math.min(100, val));

          const bh = (safeVal / 100) * plotH;

          const bx = gx + j * (barW + gap * 0.3);
          const by = padT + plotH - bh;

          return `
            <rect
              x="${bx}"
              y="${by}"
              width="${barW}"
              height="${bh}"
              fill="${colors[j]}"
            />
          `;
        })
        .join("");

      const labelX =
        gx + (3 * barW + 2 * gap * 0.3) / 2;

      return `
        ${subjBars}

        <text
          x="${labelX}"
          y="${chartH - 6}"
          font-size="7.5"
          fill="#444"
          text-anchor="middle"
        >
          ${subj}
        </text>
      `;
    })
    .join("");

  const legend = ["T1", "T2", "T3"]
    .map(
      (label, i) => `
        <rect
          x="${chartW - padR - 70 + i * 24}"
          y="2"
          width="8"
          height="8"
          fill="${colors[i]}"
        />

        <text
          x="${chartW - padR - 70 + i * 24 + 10}"
          y="9"
          font-size="7.5"
          fill="#444"
        >
          ${label}
        </text>
      `
    )
    .join("");

  return `
    <svg
      width="${chartW}"
      height="${chartH}"
      xmlns="http://www.w3.org/2000/svg"
    >
      ${gridLines}

      <line
        x1="${padL}"
        y1="${padT}"
        x2="${padL}"
        y2="${padT + plotH}"
        stroke="#999"
        stroke-width="1"
      />

      <line
        x1="${padL}"
        y1="${padT + plotH}"
        x2="${chartW - padR}"
        y2="${padT + plotH}"
        stroke="#999"
        stroke-width="1"
      />

      ${bars}
      ${legend}
    </svg>
  `;
}

// ─── Watermark ────────────────────────────────────────────────────────────────

const WATERMARK_SVG_URI = (() => {
  const phrase = "SAPIENT HEIGHTS INTERNATIONAL SCHOOL";

  const tileW = 240;
  const rowH = 9;
  const tileH = rowH;

  const textAttrs = [
    `font-family="Arial, sans-serif"`,
    `font-size="8.5"`,
    `font-weight="500"`,
    `fill="#BD742D"`,
    `textLength="${tileW - 8}"`,
    `lengthAdjust="spacing"`,
  ].join(" ");

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${tileH}" viewBox="0 0 ${tileW} ${tileH}">` +
    `<text x="0" y="${rowH - 1.5}" ${textAttrs}>${phrase}</text>` +
    `</svg>`;

  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
})();

function buildWatermark(): string {
  return `<div class="watermark" style='background-image:url("${WATERMARK_SVG_URI}");'></div>`;
}

// ─── HTML builder ─────────────────────────────────────────────────────────────

function buildReportCardHTML(
  students: Student[],
  logoDataUrl: string
): string {
  const pages = students
    .map((student) => {
      const rows = student.subjects
        .map((s) => {
          const totalMax =
            s.maxMarks.term1 +
            s.maxMarks.term2 +
            s.maxMarks.term3;

          const totalObtained =
            s.obtained.term1 +
            s.obtained.term2 +
            s.obtained.term3;

          const pct =
            totalMax > 0
              ? Math.round((totalObtained / totalMax) * 100)
              : 0;

          const grade = getGrade(pct);

          return `
            <tr>
              <td class="td-subject">
                <b>${s.subject}</b>
              </td>

              <td class="td-center td-max">
                <b>${s.maxMarks.term1}</b>
              </td>

              <td class="td-center">
                ${s.obtained.term1}
              </td>

              <td class="td-center td-max">
                <b>${s.maxMarks.term2}</b>
              </td>

              <td class="td-center">
                ${s.obtained.term2}
              </td>

              <td class="td-center td-max">
                <b>${s.maxMarks.term3}</b>
              </td>

              <td class="td-center">
                ${s.obtained.term3}
              </td>

              <td class="td-center td-marks">
                ${totalObtained}
              </td>

              <td class="td-center">
                ${pct}%
              </td>

              <td class="td-center td-grade">
                ${grade}
              </td>
            </tr>
          `;
        })
        .join("");

      const grandTotal = student.subjects.reduce(
        (acc, s) => {
          acc.obt +=
            s.obtained.term1 +
            s.obtained.term2 +
            s.obtained.term3;

          acc.max +=
            s.maxMarks.term1 +
            s.maxMarks.term2 +
            s.maxMarks.term3;

          return acc;
        },
        { obt: 0, max: 0 }
      );

      const yearPct =
        grandTotal.max > 0
          ? Math.round(
              (grandTotal.obt / grandTotal.max) * 100
            )
          : 0;

      const yearGrade = getGrade(yearPct);

      const chart = buildBarChart(student);
      const watermark = buildWatermark();

      return `
        <div class="page">

          ${watermark}

          <div class="content">

            <!-- HEADER -->
            <div class="header-row">

              <!-- SAPIENT LOGO IMAGE -->
              <div class="logo-box">
                <img
                  src="${logoDataUrl}"
                  width="220"
                  height="80"
                  alt="Sapient Heights International School"
                  class="school-logo"
                />
              </div>

              <div class="school-info">

                <div class="school-name">
                  SAPIENT HEIGHTS INTERNATIONAL SCHOOL
                </div>

                <div class="school-addr">
                  Near SBI Chowk, MR-4 Road, Vijay Nagar, Jabalpur
                  &nbsp; Mobile.: 7773885566
                </div>

                <div class="school-addr">
                  Web : www.sapientheights.net
                  &nbsp; Email: sapientjbp@gmail.com
                </div>

              </div>

            </div>

            <!-- MARKSHEET TITLE -->
            <div class="title-band">

              <div class="marksheet-label">
                MARKSHEET
              </div>

              <div class="session-label">
                Session ${student.session}
              </div>

            </div>

            <!-- STUDENT DETAILS -->
            <div class="student-section">

              <div class="student-fields">

                <div class="field-row">
                  <span class="field-label">
                    Student Name
                  </span>

                  <span class="field-colon">
                    :
                  </span>

                  <span class="field-value">
                    ${student.name}
                  </span>
                </div>

                <div class="field-row">
                  <span class="field-label">
                    Mother's Name
                  </span>

                  <span class="field-colon">
                    :
                  </span>

                  <span class="field-value">
                    ${student.motherName}
                  </span>
                </div>

                <div class="field-row">
                  <span class="field-label">
                    Father's Name
                  </span>

                  <span class="field-colon">
                    :
                  </span>

                  <span class="field-value">
                    ${student.fatherName}
                  </span>
                </div>

                <div class="field-row">
                  <span class="field-label">
                    Address
                  </span>

                  <span class="field-colon">
                    :
                  </span>

                  <span class="field-value">
                    ${student.address}
                  </span>
                </div>

              </div>

              <div class="student-right">

                <div class="student-class-dob">

                  <div class="field-row">
                    <span class="field-label">
                      Class &amp; Sec
                    </span>

                    <span class="field-colon">
                      :
                    </span>

                    <span class="field-value">
                      ${student.classLabel}
                    </span>
                  </div>

                  <div class="field-row">
                    <span class="field-label">
                      Date of Birth
                    </span>

                    <span class="field-colon">
                      :
                    </span>

                    <span class="field-value">
                      ${student.dob}
                    </span>
                  </div>

                </div>

                <div class="photo-box">

                  ${
                    student.photoUrl
                      ? `
                        <img
                          src="${student.photoUrl}"
                          width="100"
                          height="115"
                          style="object-fit:cover;"
                          onerror="this.style.display='none'"
                        />
                      `
                      : ""
                  }

                </div>

              </div>

            </div>

            <!-- MARKS TABLE -->
            <table class="marks-table">

              <thead>

                <tr>

                  <th
                    class="th-subject"
                    rowspan="2"
                  >
                    Subject
                  </th>

                  <th
                    class="th-term"
                    colspan="2"
                  >
                    Term I
                  </th>

                  <th
                    class="th-term"
                    colspan="2"
                  >
                    Term II
                  </th>

                  <th
                    class="th-term"
                    colspan="2"
                  >
                    Term III
                  </th>

                  <th
                    class="th-mid"
                    rowspan="2"
                  >
                    Marks<br />
                    Obtained
                  </th>

                  <th
                    class="th-mid"
                    rowspan="2"
                  >
                    Percentage
                  </th>

                  <th
                    class="th-mid"
                    rowspan="2"
                  >
                    Grade
                  </th>

                </tr>

                <tr>

                  <th class="th-sub">
                    Term I
                  </th>

                  <th class="th-sub">
                    Obtained
                  </th>

                  <th class="th-sub">
                    Term II
                  </th>

                  <th class="th-sub">
                    Obtained
                  </th>

                  <th class="th-sub">
                    Term III
                  </th>

                  <th class="th-sub">
                    Obtained
                  </th>

                </tr>

              </thead>

              <tbody>
                ${rows}
              </tbody>

              <tfoot>

                <tr class="grand-total-row">

                  <td
                    colspan="7"
                    class="grand-label"
                  >
                    Grand Total
                  </td>

                  <td
                    colspan="3"
                    class="td-center td-marks grand-value"
                  >
                    ${grandTotal.obt}/${grandTotal.max}
                  </td>

                </tr>

              </tfoot>

            </table>

            <!-- YEAR SUMMARY -->
            <div class="year-summary">

              <div class="ys-cell">
                <b>Year Percentage:</b>
                &nbsp;
                ${yearPct}%
              </div>

              <div class="ys-divider"></div>

              <div class="ys-cell">
                <b>Year Grade:</b>
                &nbsp;
                ${yearGrade}
              </div>

            </div>

            <!-- CO-SCHOLASTIC -->
            <table class="co-table">

              <tbody>

                <tr>

                  <td class="co-label">
                    G.K.
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.gk}
                  </td>

                  <td class="co-spacer"></td>

                  <td class="co-label">
                    Attendance
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.attendance}
                  </td>

                </tr>

                <tr>

                  <td class="co-label">
                    Art and Craft
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.artCraft}
                  </td>

                  <td class="co-spacer"></td>

                  <td class="co-label">
                    Discipline
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.discipline}
                  </td>

                </tr>

                <tr>

                  <td class="co-label">
                    Height
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.height}
                  </td>

                  <td class="co-spacer"></td>

                  <td class="co-label">
                    Weight
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.weight}
                  </td>

                </tr>

                <tr>

                  <td class="co-label">
                    Work Education
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.workEducation}
                  </td>

                  <td class="co-spacer"></td>

                  <td class="co-label">
                    Thinking Skills
                  </td>

                  <td class="co-val">
                    ${student.coScholastic.thinkingSkills}
                  </td>

                </tr>

              </tbody>

            </table>

            <!-- BOTTOM SECTION -->
            <div class="bottom-section">

              <div class="remarks-block">

                <div class="remark-line">
                  <b>Remark :</b>

                  <span class="dotted-val">
                    ${student.remark}
                  </span>
                </div>

                <div class="remark-line">
                  <b>School Re-open :</b>

                  <span class="dotted-val">
                    ${student.schoolReopenDate}
                  </span>
                </div>

                <div class="remark-line">
                  <b>Date :</b>

                  <span class="dotted-val"></span>
                </div>

              </div>

              <div class="chart-block">
                ${chart}
              </div>

            </div>

            <!-- FOOTER -->
            <div class="footer-block">

              <div class="sig-row">

                <div class="sig-item">
                  Class Teacher
                </div>

                <div class="sig-item">
                  Checked by
                </div>

                <div class="sig-item">
                  Principal
                </div>

              </div>

              <!-- GRADING SCALE -->
              <div class="grade-scale-box">

                <table class="grade-scale-table">

                  <tr>

                    <td
                      class="gs-label"
                      rowspan="2"
                    >
                      Grading on the<br />
                      point scale
                    </td>

                    <td>
                      A1 = 91 - 100
                    </td>

                    <td>
                      B1 = 71 - 80
                    </td>

                    <td>
                      C1 = 51 - 60
                    </td>

                    <td>
                      D = 33 - 40
                    </td>

                  </tr>

                  <tr>

                    <td>
                      A2 = 81 - 91
                    </td>

                    <td>
                      B2 = 61 - 70
                    </td>

                    <td>
                      C2 = 41 - 50
                    </td>

                    <td>
                      E = 32 Need Improvement
                    </td>

                  </tr>

                </table>

              </div>

            </div>

          </div>

        </div>
      `;
    })
    .join("");

  return `
<!DOCTYPE html>

<html lang="en">

<head>

<meta charset="UTF-8" />

<style>

  /* ─────────────────────────────────────────────────────────────
     PAGE SETUP
     ───────────────────────────────────────────────────────────── */

  @page {
    size: A4;
    margin: 0;
  }

  * {
    margin: 0;
    padding: 0;
    box-sizing: border-box;
  }

  html,
  body {
    margin: 0;
    padding: 0;
  }

  body {
    font-family: Arial, sans-serif;
    background: #ddd;
    font-size: 11.5px;
    color: #1a1a1a;
    padding: 10px;
  }

  /* ─────────────────────────────────────────────────────────────
     A4 PAGE
     ───────────────────────────────────────────────────────────── */

  .page {
    width: 210mm;
    height: 297mm;
    min-height: 297mm;
    max-height: 297mm;

    position: relative;

    page-break-after: always;

    border: 4px solid #c0392b;

    box-shadow:
      inset 0 0 0 1px #fff,
      inset 0 0 0 2px #c0392b;

    margin: 20px auto;

    background: #fff;

    overflow: visible;
  }

  .page:last-child {
    page-break-after: auto;
  }

  /* ─────────────────────────────────────────────────────────────
     CONTENT
     ───────────────────────────────────────────────────────────── */

  .content {
    position: relative;

    z-index: 1;

    width: 100%;
    height: 100%;

    padding: 5mm;

    display: flex;
    flex-direction: column;

    gap: 7px;

    background: transparent;

    transform-origin: top left;
  }

  /* ─────────────────────────────────────────────────────────────
     WATERMARK
     Tiled SVG background (set inline in buildWatermark), so it
     repeats until it fills the whole page.
     ───────────────────────────────────────────────────────────── */

  .watermark {
    position: absolute;

    top: 0;
    left: 0;
    right: 0;
    bottom: 0;

    background-repeat: repeat;
    background-position: 0 0;

    opacity: 0.30;

    overflow: hidden;

    z-index: 0;

    pointer-events: none;
  }

  /* ─────────────────────────────────────────────────────────────
     HEADER
     ───────────────────────────────────────────────────────────── */

  .header-row {
    display: flex;

    align-items: center;

    gap: 10px;

    margin-bottom: 2px;

    flex-shrink: 0;
  }

  .logo-box {
    width: 220px;
    height: 80px;

    flex-shrink: 0;

    display: flex;
    align-items: center;
    justify-content: center;

    overflow: hidden;
  }

  /*
   * Actual Sapient logo image.
   *
   * Same dimensions as the old manual logo:
   * 220px × 80px
   */

  .school-logo {
    width: 220px;
    height: 80px;

    display: block;

    object-fit: fill;
  }

  .school-info {
    flex: 1;
    min-width: 0;
  }

  .school-name {
    font-size: 22px;
    font-weight: 900;
    color: #c0392b;
    letter-spacing: -0.5px;
    line-height: 1.5;
    white-space: nowrap;
    transform: scaleY(1.8);
    transform-origin: left center;
    margin-bottom: 5px;
  }

  .school-addr {
    font-size: 14px;
    font-weight: 300;
    color: #333;
    margin-top: 2px;
    text-align: center;
  }

  /* ─────────────────────────────────────────────────────────────
     TITLE
     ───────────────────────────────────────────────────────────── */

  .title-band {
    text-align: center;
    padding: 3px 0 1px;
    flex-shrink: 0;
    position: relative;
  }

  .marksheet-label {
    display: inline-block;
    position: relative;

    background: #1a1a2e;

    color: #fff;

    font-size: 17px;

    font-weight: 500;

    letter-spacing: 0.4px;

    padding: 2px 20px;

    border-radius: 10px;
    z-index: 2;
  }

  .title-band::before {
    content: "";
    position: absolute;

    left: 0; right: 0; top: 25%;

    height: 2px;
    background: #e0a96d;

    z-index: 0;
  }

  .session-label {
    font-size: 20px;

    font-weight: 700;

    color: #c0392b;

    letter-spacing: 1px;

    margin-top: 4px;
  }

  /* ─────────────────────────────────────────────────────────────
     STUDENT DETAILS
     ───────────────────────────────────────────────────────────── */

  .student-section {
    display: flex;

    gap: 6px;

    border: none;

    padding: 5px 10px;

    background: transparent;

    flex-shrink: 0;
  }

  .student-fields {
    flex: 1;
    min-width: 0;
  }

  .student-right {
    display: flex;

    gap: 6px;

    align-items: flex-start;

    flex-shrink: 0;
  }

  .student-class-dob {
    min-width: 150px;
  }

  .photo-box {
    width: 100px;
    height: 115px;

    border: 1px solid #c9925a;

    flex-shrink: 0;

    overflow: hidden;

    background: transparent;

    display: flex;

    align-items: center;

    justify-content: center;

    font-size: 9px;

    color: #999;

    text-align: center;

    margin-left: 40px;

    margin-top: -5px;
  }

  .photo-box img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    object-fit: cover;
  }

  .field-row {
    display: flex;

    align-items: baseline;

    margin-bottom: 7px;
  }

  .field-label {
    font-weight: 700;

    font-size: 15px;

    min-width: 105px;

    flex-shrink: 0;
  }

  .field-colon {
    margin: 4px 14px;

    font-weight: 700;
  }

  .field-value {
    font-size: 12px;

    font-weight: 500;

    transform: scaleY(1.15);

    transform-origin: left center;

    min-width: 0;
  }

  /* ─────────────────────────────────────────────────────────────
     MARKS TABLE
     ───────────────────────────────────────────────────────────── */

  .marks-table {
    width: 100%;

    border-collapse: collapse;

    font-size: 14px;

    flex-shrink: 0;
  }

  .marks-table th,
  .marks-table td {
    border: 2px solid #e0a96d;
  }

  .th-subject {
    background: rgba(253, 235, 208, 0.7);

    font-weight: 700;

    padding: 9px 6px;

    text-align: center;

    min-width: 80px;
  }

  .th-term {
    background: rgba(253, 235, 208, 0.7);

    font-weight: 700;

    padding: 9px 3px;

    text-align: center;
  }

  .th-sub {
    background: rgba(253, 243, 227, 0.6);

    font-weight: 600;

    font-size: 10.5px;

    padding: 6px 2px;

    text-align: center;
  }

  .th-mid {
    background: rgba(253, 235, 208, 0.7);

    font-weight: 700;

    padding: 9px 3px;

    text-align: center;

    font-size: 13px;
  }

  .td-subject {
    padding: 9px 6px;

    background: transparent;

    text-align: center;
  }

  .td-center {
    text-align: center;

    padding: 9px 2px;

    background: transparent;
  }

  .td-max {
    background: rgba(253, 243, 227, 0.5);

    font-weight: 700;
  }

  .td-marks {
    font-weight: 700;
  }

  .td-grade {
    font-weight: 700;
  }

  .grand-total-row td {
    background: rgba(253, 235, 208, 0.7);

    font-weight: 700;

    padding: 6px 5px;

    border: 1px solid #e0a96d;
  }

  .grand-label {
    text-align: right;

    padding-right: 8px;

    font-size: 15px;
  }

  .grand-value {
    text-align: left;

    font-weight: 500 !important;

    font-size: 13px;
  }

  /* ─────────────────────────────────────────────────────────────
     YEAR SUMMARY
     ───────────────────────────────────────────────────────────── */

  .year-summary {
    display: flex;

    border: 1px solid #e0a96d;

    font-size: 11.5px;

    background: transparent;

    flex-shrink: 0;
  }

  .ys-cell {
    font-size: 14px;

    flex: 1;

    padding: 9px 8px;
  }

  .ys-divider {
    width: 1px;

    background: #e0a96d;
  }

  /* ─────────────────────────────────────────────────────────────
     CO-SCHOLASTIC
     ───────────────────────────────────────────────────────────── */

  .co-table {
    width: 100%;

    border-collapse: collapse;

    font-size: 13px;

    flex-shrink: 0;
  }

  .co-table td {
    border: 1px solid #e0a96d;

    padding: 8px 8px;

    background: transparent;
  }

  .co-label {
    font-size: 14px;

    font-weight: 700;

    background: rgba(253, 235, 208, 0.7) !important;

    min-width: 100px;
  }

  .co-val {
    min-width: 160px;

    font-weight: 500;
  }

  .co-spacer {
    width: 10px;

    border: none !important;

    background: transparent !important;
  }

  /* ─────────────────────────────────────────────────────────────
     BOTTOM SECTION
     ───────────────────────────────────────────────────────────── */

  .bottom-section {
    display: flex;

    gap: 8px;

    align-items: flex-start;

    margin-top: 10px;

    flex-shrink: 0;
  }

  .remarks-block {
    flex: 1;

    font-size: 12px;

    padding: 4px 0;

    min-width: 0;
  }

  .remark-line {
    margin-bottom: 6px;

    display: flex;

    align-items: baseline;

    gap: 4px;
  }

  .dotted-val {
    border-bottom: 1px dotted #555;

    flex: 1;

    min-width: 80px;

    display: inline-block;

    padding-bottom: 1px;
  }

  .chart-block {
    flex-shrink: 0;

    border: 1px solid #e0a96d;

    padding: 4px;

    background: #fff;
  }

  /* ─────────────────────────────────────────────────────────────
     FOOTER
     ───────────────────────────────────────────────────────────── */

  .footer-block {
    margin-top: auto;

    display: flex;

    flex-direction: column;

    gap: 9px;

    flex-shrink: 0;
  }

  .sig-row {
    display: flex;

    justify-content: space-between;

    border-top: 1px solid #e0a96d;

    padding-top: 5px;

    font-weight: 700;

    font-size: 11.5px;
  }

  .sig-item {
    flex: 1;

    text-align: center;
  }

  /* ─────────────────────────────────────────────────────────────
     GRADING SCALE
     ───────────────────────────────────────────────────────────── */

  .grade-scale-box {
    border: 1px solid #e0a96d;
  }

  .grade-scale-table {
    width: 100%;

    border-collapse: collapse;

    font-size: 12px;
  }

  .grade-scale-table td {
    padding: 4px 6px;

    border: 1px solid #f0d3ad;

    background: transparent;

    font-weight: 700;
  }

  .gs-label {
    font-weight: 700;

    background: rgba(253, 235, 208, 0.7);

    min-width: 80px;
  }

  /* ─────────────────────────────────────────────────────────────
     PRINT
     ───────────────────────────────────────────────────────────── */

  @media print {

    html,
    body {
      margin: 0;
      padding: 0;
      background: #fff;
    }

    body {
      background: #fff;
    }

    .page {
      margin: 0;

      width: 210mm;
      height: 297mm;

      min-height: 297mm;
      max-height: 297mm;

      box-shadow: none;

      page-break-after: always;

      overflow: visible;
    }

    .page:last-child {
      page-break-after: auto;
    }
  }

</style>

</head>

<body>

  ${pages}

</body>

</html>
  `;
}

// ─── Real data fetching ───────────────────────────────────────────────────────

async function fetchStudentIdentities(
  sessionId: string,
  classId: string
): Promise<StudentAllDBData[]> {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BACKEND_URL}/getStudentsByClass.php`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        session: sessionId,
        class: classId,
      }),
    }
  );

  const data = await res.json();

  if (data.error) {
    throw new Error(
      data.message || "Failed to fetch students data"
    );
  }

  return (
    Array.isArray(data.studentsData)
      ? data.studentsData
      : [data.studentsData]
  ) ?? [];
}

async function fetchReportCardsData(
  sessionId: string,
  classId: string
): Promise<ReportCardsApiResult> {
  const res = await fetch(
    `${process.env.NEXT_PUBLIC_BACKEND_URL}/getReportCardsData.php`,
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
      },

      body: JSON.stringify({
        sessionId,
        classId,
      }),
    }
  );

  const data = await res.json();

  if (data.error) {
    throw new Error(
      data.message ||
        `getReportCardsData.php returned an error: ${JSON.stringify(
          data
        )}`
    );
  }

  const raw = data.reportCardsData;
  let termSheetData: StudentTermSheet[];

  if (Array.isArray(raw)) {
    termSheetData = raw;
  } else if (raw && typeof raw === "object") {
    termSheetData = [raw as StudentTermSheet];
  } else if (!raw) {
    termSheetData = [];
  } else {
    throw new Error(
      `getReportCardsData.php returned an unexpected reportCardsData shape: ${JSON.stringify(
        data
      )}`
    );
  }

  // Distinct, non-quiz subjects for this session + class
  const subjects: string[] = Array.isArray(data.subjects)
    ? data.subjects.filter(
        (s: unknown): s is string =>
          typeof s === "string" && s.length > 0
      )
    : [];

  return { termSheetData, subjects };
}

// ─── Marks aggregation ────────────────────────────────────────────────────────

const TERM_KEYS = [
  "term1",
  "term2",
  "term3",
] as const;

type TermKey = (typeof TERM_KEYS)[number];

function aggregateSubjectMarks(
  sId: string,
  subjectId: string,
  termSheetData: StudentTermSheet[]
): SubjectMarks {
  const obtained: SubjectMarks["obtained"] = {
    term1: 0,
    term2: 0,
    term3: 0,
  };

  const maxMarks: SubjectMarks["maxMarks"] = {
    term1: 0,
    term2: 0,
    term3: 0,
  };

  TERM_OPTIONS.forEach((term, idx) => {
    const key: TermKey = TERM_KEYS[idx];

    let termObtained = 0;
    let termMax = 0;

    EXAM_TYPE_OPTIONS.forEach((exam) => {
      const record = termSheetData.find(
        (d) =>
          d.sId === sId &&
          d.examName === term &&
          d.subjectId === subjectId &&
          d.examType === exam
      );

      if (record?.marks) {
        termObtained += Number(record.marks);
      }

      if (record?.maxMarks) {
        termMax += Number(record.maxMarks);
      }
    });

    obtained[key] = termObtained;
    maxMarks[key] = termMax;
  });

  return {
    subject: subjectId,
    obtained,
    maxMarks,
  };
}

// ─── Single-mark subject grade ────────────────────────────────────────────────

function aggregateSingleMarkGrade(
  sId: string,
  subjectId: string,
  termSheetData: StudentTermSheet[]
): string {
  let obtained = 0;
  let max = 0;

  TERM_OPTIONS.forEach((term) => {
    const record = termSheetData.find(
      (d) =>
        d.sId === sId &&
        d.examName === term &&
        d.subjectId === subjectId &&
        d.examType === SINGLE_MARK_EXAM_TYPE
    );

    if (record?.marks) {
      obtained += Number(record.marks);
    }

    if (record?.maxMarks) {
      max += Number(record.maxMarks);
    }
  });

  const pct =
    max > 0
      ? Math.round((obtained / max) * 100)
      : 0;

  return getGrade(pct);
}

// ─── Map API data into Student ────────────────────────────────────────────────

function mapToStudent(
  identity: StudentAllDBData,
  termSheetData: StudentTermSheet[],
  subjects: string[],
  extra: StudentExtraData | undefined,
  sessionId: string,
  schoolReopenDate: string
): Student {
  const subjectMarks = subjects.map((sub) =>
    aggregateSubjectMarks(
      identity.sId,
      sub,
      termSheetData
    )
  );

  const pic =
  typeof identity.studentPic === "string" ? (identity.studentPic as string).trim() : "";

  const photoUrl =
    pic && pic !== "null" && pic !== "undefined"
      ? `${process.env.NEXT_PUBLIC_BACKEND_URL}/uploads/students/${encodeURIComponent(
          identity.sId
        )}/${encodeURIComponent(pic)}`
      : "";

  return {
    id: identity.sId,

    name: identity.studentName,

    motherName: identity.motherName,

    fatherName: identity.fatherName,

    address: identity.address,

    dob: formatDate(identity.dob),

    classLabel: `${identity.curClass} - ${identity.curSection}`,

    session: sessionId,

    photoUrl,

    subjects: subjectMarks,

    coScholastic: {
      gk: aggregateSingleMarkGrade(
        identity.sId,
        "GK",
        termSheetData
      ),

      artCraft: aggregateSingleMarkGrade(
        identity.sId,
        "Art",
        termSheetData
      ),

      height: extra?.height ?? "",

      workEducation:
        extra?.workEducation ?? "",

      attendance:
        extra?.attendance ?? "",

      discipline:
        extra?.discipline ?? "",

      weight:
        extra?.weight ?? "",

      thinkingSkills:
        extra?.thinkingSkill ?? "",
    },

    remark: extra?.remark ?? "",

    schoolReopenDate:
      schoolReopenDate ? formatDate(schoolReopenDate) : "TBD",
  };
}

// ─── Automatically fit report cards to A4 ─────────────────────────────────────

async function fitReportCardsToA4(
  page: Page
): Promise<void> {
  await page.evaluate(() => {
    const pages = Array.from(
      document.querySelectorAll<HTMLElement>(".page")
    );

    pages.forEach((pageElement) => {
      const content =
        pageElement.querySelector<HTMLElement>(
          ".content"
        );

      if (!content) {
        return;
      }

      content.style.transform = "none";
      content.style.width = "100%";

      const pageHeight =
        pageElement.getBoundingClientRect().height;

      const pageWidth =
        pageElement.getBoundingClientRect().width;

      const safePadding = 12;

      const availableHeight =
        pageHeight - safePadding;

      const contentHeight =
        content.scrollHeight;

      if (
        contentHeight <= availableHeight
      ) {
        return;
      }

      let scale =
        availableHeight / contentHeight;

      scale = Math.max(scale, 0.70);

      content.style.width =
        `${100 / scale}%`;

      content.style.transform =
        `scale(${scale})`;

      const scaledWidth =
        pageWidth * scale;

      if (scaledWidth > pageWidth) {
        const widthScale =
          pageWidth / scaledWidth;

        const finalScale =
          scale * widthScale;

        content.style.width =
          `${100 / finalScale}%`;

        content.style.transform =
          `scale(${finalScale})`;
      }
    });
  });
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST(
  req: NextRequest
) {
  let browser: Browser | null = null;

  try {
    const {
      sessionId,
      classId,
      extraData,
      schoolReopenDate,
      students,
    }: ReportCardRequestBody =
      await req.json();

    if (!sessionId || !classId) {
      return NextResponse.json(
        {
          error:
            "sessionId and classId are required",
        },
        {
          status: 400,
        }
      );
    }

    // ─────────────────────────────────────────────
    // LOAD LOGO
    // ─────────────────────────────────────────────

    const logoDataUrl =
      await getSapientLogoDataUrl();

    // ─────────────────────────────────────────────
    // FETCH DATA
    // ─────────────────────────────────────────────

    const [
      identities,
      { termSheetData, subjects: fetchedSubjects },
    ] = await Promise.all([
      Array.isArray(students) &&
      students.length > 0
        ? Promise.resolve(students)
        : fetchStudentIdentities(
            sessionId,
            classId
          ),

      fetchReportCardsData(
        sessionId,
        classId
      ),
    ]);

    if (identities.length === 0) {
      return NextResponse.json(
        {
          error: "No students found",
        },
        {
          status: 404,
        }
      );
    }

    // ─────────────────────────────────────────────
    // SUBJECTS (from getReportCardsData.php)
    // ─────────────────────────────────────────────


    const subjects = fetchedSubjects.filter(
      (s) => !CO_SCHOLASTIC_SUBJECTS.includes(s)
    );

    if (subjects.length === 0) {
      return NextResponse.json(
        {
          error:
            "No subjects found for this class",
        },
        {
          status: 404,
        }
      );
    }

    // ─────────────────────────────────────────────
    // BUILD STUDENTS
    // ─────────────────────────────────────────────

    const studentsData =
      identities.map((identity) =>
        mapToStudent(
          identity,
          termSheetData,
          subjects,
          extraData?.[identity.sId],
          sessionId,
          schoolReopenDate ?? ""
        )
      );

    // ───── EMBED STUDENT PHOTOS ───── 
    const BATCH = 1;
    for (let i = 0; i < studentsData.length; i += BATCH) {
      await Promise.all(
        studentsData.slice(i, i + BATCH).map(async (s) => {
          if (s.photoUrl) s.photoUrl = await fetchPhotoDataUrl(s.photoUrl);
        })
      );
    }

    // ─────────────────────────────────────────────
    // BUILD HTML
    // ─────────────────────────────────────────────

    const html =
      buildReportCardHTML(
        studentsData,
        logoDataUrl
      );

    // ─────────────────────────────────────────────
    // START BROWSER
    // ─────────────────────────────────────────────

    const isProduction =
      process.env.NODE_ENV ===
      "production";

    if (isProduction) {
      const chromium =
        (
          await import(
            "@sparticuz/chromium"
          )
        ).default;

      const puppeteer =
        (
          await import(
            "puppeteer-core"
          )
        ).default;

      browser =
        await puppeteer.launch({
          args: chromium.args,

          executablePath:
            await chromium.executablePath(),

          headless: true,
        });
    } else {
      const puppeteer =
        (
          await import(
            "puppeteer"
          )
        ).default;

      browser =
        await puppeteer.launch({
          headless: true,
        });
    }

    // ─────────────────────────────────────────────
    // NEW PAGE
    // ─────────────────────────────────────────────

    const page =
      await browser.newPage();

    await page.setViewport({
      width: 794,
      height: 1123,
      deviceScaleFactor: 1,
    });

    await page.setContent(
      html,
      {
        waitUntil:
          "domcontentloaded",
      }
    );

    // ─────────────────────────────────────────────
    // WAIT FOR STUDENT PHOTOS
    // ─────────────────────────────────────────────

    await page.evaluate(() => {
      const IMG_TIMEOUT_MS = 8000;

      const images =
        Array.from(
          document.images
        );

      return Promise.all(
        images.map((img) => {
          if (img.complete) {
            return Promise.resolve();
          }

          return new Promise<void>(
            (resolve) => {
              let resolved = false;

              const done = () => {
                if (resolved) {
                  return;
                }

                resolved = true;
                resolve();
              };

              img.addEventListener(
                "load",
                done,
                { once: true }
              );

              img.addEventListener(
                "error",
                done,
                { once: true }
              );

              setTimeout(
                done,
                IMG_TIMEOUT_MS
              );
            }
          );
        })
      );
    });

    // ─────────────────────────────────────────────
    // WAIT FOR FONT / LAYOUT
    // ─────────────────────────────────────────────

    await page.evaluate(async () => {
      if (
        document.fonts &&
        document.fonts.ready
      ) {
        await document.fonts.ready;
      }
    });

    await page.evaluate(() => {
      return new Promise<void>(
        (resolve) => {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              resolve();
            });
          });
        }
      );
    });

    // ─────────────────────────────────────────────
    // AUTO-FIT CONTENT TO A4
    // ─────────────────────────────────────────────

    await fitReportCardsToA4(
      page
    );

    await page.evaluate(() => {
      return new Promise<void>(
        (resolve) => {
          requestAnimationFrame(() => {
            resolve();
          });
        }
      );
    });

    // ─────────────────────────────────────────────
    // GENERATE PDF
    // ─────────────────────────────────────────────

    const pdf =
      await page.pdf({
        format: "A4",

        printBackground: true,

        preferCSSPageSize: true,

        margin: {
          top: "0mm",
          right: "0mm",
          bottom: "0mm",
          left: "0mm",
        },
      });

    // ─────────────────────────────────────────────
    // CLOSE BROWSER
    // ─────────────────────────────────────────────

    await browser.close();

    browser = null;

    // ─────────────────────────────────────────────
    // RESPONSE
    // ─────────────────────────────────────────────

    return new NextResponse(
      Buffer.from(pdf),
      {
        headers: {
          "Content-Type":
            "application/pdf",

          "Content-Disposition":
            `attachment; filename="report-cards-${classId}-${sessionId}.pdf"`,
        },
      }
    );
  } catch (err) {
    console.error(
      "PDF generation error:",
      err
    );

    if (browser) {
      try {
        await browser.close();
      } catch {
        // Ignore browser-close errors.
      }
    }

    const message =
      err instanceof Error
        ? err.message
        : "Failed to generate PDF";

    return NextResponse.json(
      {
        error:
          "Failed to generate PDF",

        detail: message,
      },
      {
        status: 500,
      }
    );
  }
}