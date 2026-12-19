import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { formatDepartmentHeading, getDepartmentByShort } from '@/lib/kuet-departments'

export type TopsheetTemplate = 'sessional' | 'assignment'

export interface TopsheetFormData {
  template: TopsheetTemplate
  // Common course & department
  departmentShort: string
  courseNo: string
  courseTitle: string
  // Sessional Report fields
  sessionalHeading: string // default: 'SESSIONAL REPORT'
  experimentNo: string
  experimentName: string
  dateOfPerformance: string
  // Assignment Cover fields
  assignmentNo: string
  topic: string
  // Dates
  submissionDate: string
  // Submitted To (Assignment Cover)
  teacherName: string
  teacherDesignation: string
  teacherDepartmentShort: string
  secondTeacherName: string
  secondTeacherDesignation: string
  secondTeacherDepartmentShort: string
  // Submitted By (Student)
  studentName: string
  studentRoll: string
  studentGroup: string
  studentSection: string
  year: string
  term: string
}

export const DEFAULT_TOPSHEET_DATA: TopsheetFormData = {
  template: 'sessional',
  departmentShort: 'IEM',
  courseNo: '',
  courseTitle: '',
  sessionalHeading: 'SESSIONAL REPORT',
  experimentNo: '',
  experimentName: '',
  dateOfPerformance: '',
  assignmentNo: '',
  topic: '',
  submissionDate: '',
  teacherName: '',
  teacherDesignation: 'Lecturer',
  teacherDepartmentShort: 'IEM',
  secondTeacherName: '',
  secondTeacherDesignation: 'Lecturer',
  secondTeacherDepartmentShort: 'IEM',
  studentName: '',
  studentRoll: '',
  studentGroup: '',
  studentSection: '',
  year: '1st',
  term: '1st',
}

interface EmbeddedSerifFonts {
  regular: PDFFont
  bold: PDFFont
  boldItalic: PDFFont
  universityTitle: PDFFont
  cabinSketchAmpersand: PDFFont
  handwriting: PDFFont
  handwritingBold: PDFFont
  isCustomUnicode: boolean
}

function cleanText(text: string, isCustomUnicode: boolean): string {
  const normalized = text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\s+/g, ' ')
    .trim()

  if (isCustomUnicode) return normalized
  return normalized.replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ').replace(/\s+/g, ' ').trim()
}

function formatDisplayDate(raw: string, isCustomUnicode: boolean): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
  }
  return cleanText(trimmed, isCustomUnicode)
}

function wrapText(
  text: string,
  font: PDFFont,
  size: number,
  maxWidth: number,
  isCustomUnicode: boolean,
): string[] {
  const clean = cleanText(text, isCustomUnicode)
  if (!clean) return []
  const words = clean.split(' ')
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate
    } else {
      if (current) lines.push(current)
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let chunk = ''
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
            chunk += ch
          } else {
            if (chunk) lines.push(chunk)
            chunk = ch
          }
        }
        current = chunk
      } else {
        current = word
      }
    }
  }
  if (current) lines.push(current)
  return lines
}

async function fetchPublicAsset(url: string): Promise<Uint8Array | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    const buf = await res.arrayBuffer()
    return buf.byteLength > 0 ? new Uint8Array(buf) : null
  } catch {
    return null
  }
}

async function embedClassySerifFonts(pdfDoc: PDFDocument): Promise<EmbeddedSerifFonts> {
  pdfDoc.registerFontkit(fontkit)

  let regular: PDFFont
  let bold: PDFFont
  let boldItalic: PDFFont
  let isCustomUnicode = false

  const [
    regularBytes,
    boldBytes,
    boldItalicBytes,
    sketchBytes,
    cabinSketchBytes,
    digistripBytes,
    digistripBoldBytes,
  ] = await Promise.all([
    fetchPublicAsset('/fonts/DejaVuSerif.ttf'),
    fetchPublicAsset('/fonts/DejaVuSerif-Bold.ttf'),
    fetchPublicAsset('/fonts/DejaVuSerif-BoldItalic.ttf'),
    fetchPublicAsset('/fonts/Sketch_Chalk.otf'),
    fetchPublicAsset('/fonts/CabinSketch-Regular.ttf'),
    fetchPublicAsset('/fonts/digistrip.ttf'),
    fetchPublicAsset('/fonts/digistrip_b.ttf'),
  ])

  try {
    if (regularBytes && boldBytes && boldItalicBytes) {
      ;[regular, bold, boldItalic] = await Promise.all([
        pdfDoc.embedFont(regularBytes, { subset: true }),
        pdfDoc.embedFont(boldBytes, { subset: true }),
        pdfDoc.embedFont(boldItalicBytes, { subset: true }),
      ])
      isCustomUnicode = true
    } else {
      throw new Error('DejaVu Serif bytes missing')
    }
  } catch {
    ;[regular, bold, boldItalic] = await Promise.all([
      pdfDoc.embedFont(StandardFonts.TimesRoman),
      pdfDoc.embedFont(StandardFonts.TimesRomanBold),
      pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    ])
  }

  let universityTitle = bold
  if (sketchBytes) {
    try {
      universityTitle = await pdfDoc.embedFont(sketchBytes, { subset: true })
    } catch {
      universityTitle = bold
    }
  }

  let cabinSketchAmpersand: PDFFont
  if (cabinSketchBytes) {
    try {
      cabinSketchAmpersand = await pdfDoc.embedFont(cabinSketchBytes, { subset: true })
    } catch {
      cabinSketchAmpersand = await pdfDoc.embedFont(StandardFonts.TimesRoman)
    }
  } else {
    cabinSketchAmpersand = await pdfDoc.embedFont(StandardFonts.TimesRoman)
  }

  let handwriting = regular
  if (digistripBytes) {
    try {
      handwriting = await pdfDoc.embedFont(digistripBytes, { subset: true })
    } catch {
      handwriting = regular
    }
  }

  let handwritingBold = handwriting
  if (digistripBoldBytes) {
    try {
      handwritingBold = await pdfDoc.embedFont(digistripBoldBytes, { subset: true })
    } catch {
      handwritingBold = handwriting
    }
  }

  return {
    regular,
    bold,
    boldItalic,
    universityTitle,
    cabinSketchAmpersand,
    handwriting,
    handwritingBold,
    isCustomUnicode,
  }
}

function drawEngineeringAndTechnologyLine(
  page: PDFPage,
  centerX: number,
  y: number,
  size: number,
  titleFont: PDFFont,
  ampFont: PDFFont,
  color: ReturnType<typeof rgb>,
) {
  const part1 = 'Engineering '
  const amp = '&'
  const part2 = ' Technology'
  const ampSize = size
  const w1 = titleFont.widthOfTextAtSize(part1, size)
  const wAmp = ampFont.widthOfTextAtSize(amp, ampSize)
  const w2 = titleFont.widthOfTextAtSize(part2, size)
  const startX = centerX - (w1 + wAmp + w2) / 2

  page.drawText(part1, { x: startX, y, size, font: titleFont, color })
  page.drawText(amp, { x: startX + w1, y, size: ampSize, font: ampFont, color })
  page.drawText(part2, { x: startX + w1 + wAmp, y, size, font: titleFont, color })
}

async function drawPrintKloudWatermark(pdfDoc: PDFDocument, page: PDFPage) {
  const { width } = page.getSize()
  const watermarkBytes =
    (await fetchPublicAsset('/printkloud-watermark.png')) ??
    (await fetchPublicAsset('/logo.jpg'))
  if (!watermarkBytes) return

  try {
    const isPng = watermarkBytes[0] === 0x89 && watermarkBytes[1] === 0x50
    const image = isPng
      ? await pdfDoc.embedPng(watermarkBytes)
      : await pdfDoc.embedJpg(watermarkBytes)

    const size = 34
    const margin = 20
    page.drawImage(image, {
      x: width - margin - size,
      y: margin,
      width: size,
      height: size,
      opacity: 0.3,
    })
  } catch {
    // Non-blocking watermark fallback
  }
}

async function drawSessionalReportPdf(
  pdfDoc: PDFDocument,
  page: PDFPage,
  data: TopsheetFormData,
  fonts: EmbeddedSerifFonts,
  kuetLogoBytes: Uint8Array | null,
) {
  const { width, height } = page.getSize() // 595.28 x 841.89 (A4)
  const {
    regular,
    bold,
    boldItalic,
    universityTitle,
    cabinSketchAmpersand,
    handwriting,
    handwritingBold,
    isCustomUnicode,
  } = fonts
  const black = rgb(0, 0, 0)

  const marginLeft = 64
  const marginRight = width - 64
  const contentWidth = marginRight - marginLeft

  // 1. Header: KUET Crest (Left) + Bold University Title (Right)
  const headerTopY = height - 64
  const crestW = 54
  const crestH = 61
  const crestX = marginLeft + 20
  const crestY = headerTopY - crestH

  if (kuetLogoBytes) {
    try {
      const crestImg = await pdfDoc.embedPng(kuetLogoBytes)
      page.drawImage(crestImg, {
        x: crestX,
        y: crestY,
        width: crestW,
        height: crestH,
      })
    } catch {
      // Skip if logo cannot be embedded
    }
  }

  const titleAreaLeft = crestX + crestW + 14
  const titleAreaWidth = marginRight - titleAreaLeft - 8
  const titleCenterX = titleAreaLeft + titleAreaWidth / 2
  const uniLine1 = 'Khulna University of'
  const uniSize = 20

  const line1W = universityTitle.widthOfTextAtSize(uniLine1, uniSize)

  page.drawText(uniLine1, {
    x: titleCenterX - line1W / 2,
    y: headerTopY - 22,
    size: uniSize,
    font: universityTitle,
    color: black,
  })
  drawEngineeringAndTechnologyLine(
    page,
    titleCenterX,
    headerTopY - 47,
    uniSize,
    universityTitle,
    cabinSketchAmpersand,
    black,
  )

  // 2. Centered Boxed Title: SESSIONAL REPORT
  const headingText = cleanText(data.sessionalHeading || 'SESSIONAL REPORT', isCustomUnicode).toUpperCase()
  const headingSize = 11.5
  const headingW = bold.widthOfTextAtSize(headingText, headingSize)
  const boxW = Math.max(176, headingW + 34)
  const boxH = 22
  const boxX = (width - boxW) / 2
  const boxY = height - 166

  page.drawRectangle({
    x: boxX,
    y: boxY,
    width: boxW,
    height: boxH,
    borderColor: black,
    borderWidth: 0.9,
  })
  page.drawText(headingText, {
    x: (width - headingW) / 2,
    y: boxY + 7,
    size: headingSize,
    font: bold,
    color: black,
  })

  // 3. Underlined Form Fields matching Official KUET Sessional Report
  const fieldSize = 10.5
  let y = height - 212

  // Row 1: Department of ... (left) & Course No. _____ (right)
  const deptText = cleanText(formatDepartmentHeading(data.departmentShort), isCustomUnicode)
  const courseLabel = 'Course No.'
  const courseNoVal = cleanText(data.courseNo, isCustomUnicode)
  const courseFieldWidth = 108
  const courseLabelW = regular.widthOfTextAtSize(courseLabel, fieldSize)
  const courseStartX = marginRight - courseFieldWidth - courseLabelW - 5

  const maxDeptW = courseStartX - marginLeft - 14
  let deptSize = fieldSize
  while (deptSize > 8.5 && regular.widthOfTextAtSize(deptText, deptSize) > maxDeptW) {
    deptSize -= 0.35
  }
  page.drawText(deptText, {
    x: marginLeft,
    y,
    size: deptSize,
    font: regular,
    color: black,
  })

  page.drawText(courseLabel, {
    x: courseStartX,
    y,
    size: fieldSize,
    font: regular,
    color: black,
  })
  const courseLineStartX = courseStartX + courseLabelW + 5
  page.drawLine({
    start: { x: courseLineStartX, y: y - 2.5 },
    end: { x: marginRight, y: y - 2.5 },
    thickness: 0.75,
    color: black,
  })
  if (courseNoVal) {
    const courseValMaxW = marginRight - courseLineStartX - 8
    let courseValSize = fieldSize
    while (
      courseValSize > 8 &&
      handwritingBold.widthOfTextAtSize(courseNoVal, courseValSize) > courseValMaxW
    ) {
      courseValSize -= 0.4
    }
    page.drawText(courseNoVal, {
      x: courseLineStartX + 4,
      y: y + 0.5,
      size: courseValSize,
      font: handwritingBold,
      color: black,
    })
  }

  // Row 2: Experiment No. _____________________
  y -= 28
  const expNoLabel = 'Experiment No.'
  const expNoLabelW = regular.widthOfTextAtSize(expNoLabel, fieldSize)
  const expNoLineStartX = marginLeft + expNoLabelW + 6
  const expNoLineEndX = marginLeft + contentWidth * 0.56

  page.drawText(expNoLabel, {
    x: marginLeft,
    y,
    size: fieldSize,
    font: regular,
    color: black,
  })
  page.drawLine({
    start: { x: expNoLineStartX, y: y - 2.5 },
    end: { x: expNoLineEndX, y: y - 2.5 },
    thickness: 0.75,
    color: black,
  })
  const expNoVal = cleanText(data.experimentNo, isCustomUnicode)
  if (expNoVal) {
    page.drawText(expNoVal, {
      x: expNoLineStartX + 6,
      y: y + 0.5,
      size: fieldSize,
      font: handwritingBold,
      color: black,
    })
  }

  // Row 3 & 4: Name of the Experiment __________________________________
  y -= 28
  const expNameLabel = 'Name of the Experiment'
  const expNameLabelW = regular.widthOfTextAtSize(expNameLabel, fieldSize)
  const expNameLine1StartX = marginLeft + expNameLabelW + 6
  const expNameLine1Width = marginRight - expNameLine1StartX

  page.drawText(expNameLabel, {
    x: marginLeft,
    y,
    size: fieldSize,
    font: regular,
    color: black,
  })
  page.drawLine({
    start: { x: expNameLine1StartX, y: y - 2.5 },
    end: { x: marginRight, y: y - 2.5 },
    thickness: 0.75,
    color: black,
  })

  const line2Y = y - 24
  page.drawLine({
    start: { x: marginLeft, y: line2Y - 2.5 },
    end: { x: marginRight, y: line2Y - 2.5 },
    thickness: 0.75,
    color: black,
  })

  const expNameClean = cleanText(data.experimentName, isCustomUnicode)
  if (expNameClean) {
    const words = expNameClean.split(' ')
    let firstLine = ''
    let idx = 0
    while (idx < words.length) {
      const candidate = firstLine ? `${firstLine} ${words[idx]}` : words[idx]
      if (handwriting.widthOfTextAtSize(candidate, fieldSize) <= expNameLine1Width - 8) {
        firstLine = candidate
        idx++
      } else {
        break
      }
    }
    if (!firstLine && words.length > 0) {
      firstLine = words[0]
      idx = 1
    }
    page.drawText(firstLine, {
      x: expNameLine1StartX + 5,
      y: y + 0.5,
      size: fieldSize,
      font: handwriting,
      color: black,
    })

    if (idx < words.length) {
      const remainder = words.slice(idx).join(' ')
      const wrappedRest = wrapText(
        remainder,
        handwriting,
        fieldSize,
        contentWidth - 8,
        isCustomUnicode,
      )
      if (wrappedRest[0]) {
        page.drawText(wrappedRest[0], {
          x: marginLeft + 4,
          y: line2Y + 0.5,
          size: fieldSize,
          font: handwriting,
          color: black,
        })
      }
    }
  }

  // 4. Large Bordered Remarks Box
  const remarksTopY = line2Y - 24
  const remarksBottomY = 264
  const remarksHeight = remarksTopY - remarksBottomY

  page.drawRectangle({
    x: marginLeft,
    y: remarksBottomY,
    width: contentWidth,
    height: remarksHeight,
    borderColor: black,
    borderWidth: 0.9,
  })
  page.drawText('Remarks', {
    x: marginLeft + 8,
    y: remarksTopY - 17,
    size: 11.5,
    font: boldItalic,
    color: black,
  })

  // 5. Bottom Metadata Block — Strictly Aligned Columns (Same Label X, Colon X, Value X)
  const metaSize = 10.2
  const rightLabelX = width / 2 + 8
  const rightColonX = rightLabelX + 66
  const rightValX = rightColonX + 10
  const rightStartY = 216
  const rowGap = 24

  const rightRows: [string, string][] = [
    ['Name', cleanText(data.studentName, isCustomUnicode)],
    ['Roll No.', cleanText(data.studentRoll, isCustomUnicode)],
    ['Group No.', cleanText(data.studentGroup, isCustomUnicode)],
    ['Year', cleanText(data.year, isCustomUnicode)],
    ['Semester', cleanText(data.term, isCustomUnicode)],
  ]

  rightRows.forEach(([label, val], i) => {
    const rowY = rightStartY - i * rowGap
    page.drawText(label, {
      x: rightLabelX,
      y: rowY,
      size: metaSize,
      font: regular,
      color: black,
    })
    page.drawText(':', {
      x: rightColonX,
      y: rowY,
      size: metaSize,
      font: regular,
      color: black,
    })
    if (val) {
      const maxValW = marginRight - rightValX
      let valSize = metaSize
      while (valSize > 8 && handwriting.widthOfTextAtSize(val, valSize) > maxValW) {
        valSize -= 0.4
      }
      page.drawText(val, {
        x: rightValX,
        y: rowY,
        size: valSize,
        font: handwriting,
        color: black,
      })
    }
  })

  // Bottom-left: Date of Performance & Date of Submission strictly aligned with Year & Semester
  const leftColonX = marginLeft + 114
  const leftValX = leftColonX + 10
  const perfY = rightStartY - 3 * rowGap
  const subY = rightStartY - 4 * rowGap
  const perfDate = formatDisplayDate(data.dateOfPerformance, isCustomUnicode)
  const subDate = formatDisplayDate(data.submissionDate, isCustomUnicode)

  const leftRows: [string, string, number][] = [
    ['Date of Performance', perfDate, perfY],
    ['Date of Submission', subDate, subY],
  ]

  for (const [label, val, rowY] of leftRows) {
    page.drawText(label, {
      x: marginLeft,
      y: rowY,
      size: metaSize,
      font: regular,
      color: black,
    })
    page.drawText(':', {
      x: leftColonX,
      y: rowY,
      size: metaSize,
      font: regular,
      color: black,
    })
    if (val) {
      page.drawText(val, {
        x: leftValX,
        y: rowY,
        size: metaSize,
        font: handwriting,
        color: black,
      })
    }
  }
}

async function drawAssignmentCoverPdf(
  pdfDoc: PDFDocument,
  page: PDFPage,
  data: TopsheetFormData,
  fonts: EmbeddedSerifFonts,
  kuetLogoBytes: Uint8Array | null,
) {
  const { width, height } = page.getSize() // 595.28 x 841.89 (A4)
  const {
    regular,
    bold,
    universityTitle,
    cabinSketchAmpersand,
    handwriting,
    handwritingBold,
    isCustomUnicode,
  } = fonts
  const black = rgb(0, 0, 0)

  const marginLeft = 66
  const marginRight = width - 66
  const contentWidth = marginRight - marginLeft

  // 1. Centered KUET Crest at Top
  const crestW = 66
  const crestH = 75
  const crestY = height - 130
  if (kuetLogoBytes) {
    try {
      const crestImg = await pdfDoc.embedPng(kuetLogoBytes)
      page.drawImage(crestImg, {
        x: (width - crestW) / 2,
        y: crestY,
        width: crestW,
        height: crestH,
      })
    } catch {
      // Skip if unavailable
    }
  }

  // 2. Centered University Name (Sketch Chalk font, Cabin Sketch for "&")
  const uniSize = 24
  const uniLine1 = 'Khulna University of'
  const u1W = universityTitle.widthOfTextAtSize(uniLine1, uniSize)

  page.drawText(uniLine1, {
    x: (width - u1W) / 2,
    y: height - 168,
    size: uniSize,
    font: universityTitle,
    color: black,
  })
  drawEngineeringAndTechnologyLine(
    page,
    width / 2,
    height - 199,
    uniSize,
    universityTitle,
    cabinSketchAmpersand,
    black,
  )

  // 3. Centered Department Subtitle
  const deptLabel = formatDepartmentHeading(data.departmentShort)
  const deptLines = wrapText(deptLabel, regular, 13, contentWidth, isCustomUnicode)
  let y = height - 238
  for (const line of deptLines) {
    const lw = regular.widthOfTextAtSize(line, 13)
    page.drawText(line, {
      x: (width - lw) / 2,
      y,
      size: 13,
      font: regular,
      color: black,
    })
    y -= 19
  }

  // 4. Strictly Aligned Course & Assignment Details
  y -= 20
  const detailSize = 12
  const detailColonX = marginLeft + 118
  const detailValX = detailColonX + 10
  const detailRows: [string, string][] = [
    ['Course Title', cleanText(data.courseTitle, isCustomUnicode)],
    ['Course No.', cleanText(data.courseNo, isCustomUnicode)],
    ['Assignment No.', cleanText(data.assignmentNo, isCustomUnicode)],
    ['Topic', cleanText(data.topic, isCustomUnicode)],
    ['Submission Date', formatDisplayDate(data.submissionDate, isCustomUnicode)],
  ]

  for (const [label, value] of detailRows) {
    page.drawText(label, {
      x: marginLeft,
      y,
      size: detailSize,
      font: regular,
      color: black,
    })
    page.drawText(':', {
      x: detailColonX,
      y,
      size: detailSize,
      font: regular,
      color: black,
    })

    if (value) {
      const availW = marginRight - detailValX
      const wrapped = wrapText(value, handwriting, detailSize - 0.5, availW, isCustomUnicode)
      if (wrapped.length > 0) {
        page.drawText(wrapped[0], {
          x: detailValX,
          y,
          size: detailSize - 0.5,
          font: handwriting,
          color: black,
        })
        for (let i = 1; i < Math.min(wrapped.length, 3); i++) {
          y -= 17
          page.drawText(wrapped[i], {
            x: detailValX,
            y,
            size: detailSize - 0.5,
            font: handwriting,
            color: black,
          })
        }
      }
    }
    y -= 27
  }

  // 5. Two-Column Bordered Table: Submitted To | Submitted By (Uniform Left Alignment!)
  const tableTopY = Math.min(y - 12, 345)
  const tableBottomY = 78
  const tableHeight = tableTopY - tableBottomY
  const colW = contentWidth / 2
  const midX = marginLeft + colW

  page.drawRectangle({
    x: marginLeft,
    y: tableBottomY,
    width: contentWidth,
    height: tableHeight,
    borderColor: black,
    borderWidth: 0.9,
  })
  page.drawLine({
    start: { x: midX, y: tableTopY },
    end: { x: midX, y: tableBottomY },
    thickness: 0.9,
    color: black,
  })

  const cellPad = 14
  const cellMaxW = colW - cellPad * 2
  const cellHeadingSize = 12.5
  const cellBodySize = 11

  // Left Column: Submitted To (Uniform Left Alignment)
  let leftY = tableTopY - 24
  page.drawText('Submitted To:', {
    x: marginLeft + cellPad,
    y: leftY,
    size: cellHeadingSize,
    font: bold,
    color: black,
  })
  leftY -= 24

  const drawTeacherBlock = (name: string, designation: string, deptShort: string) => {
    const cleanName = cleanText(name, isCustomUnicode)
    if (!cleanName) return
    for (const line of wrapText(cleanName, handwritingBold, cellBodySize - 0.5, cellMaxW, isCustomUnicode)) {
      page.drawText(line, {
        x: marginLeft + cellPad,
        y: leftY,
        size: cellBodySize - 0.5,
        font: handwritingBold,
        color: black,
      })
      leftY -= 16
    }
    const cleanDesig = cleanText(designation, isCustomUnicode)
    if (cleanDesig) {
      page.drawText(cleanDesig, {
        x: marginLeft + cellPad,
        y: leftY,
        size: cellBodySize - 0.8,
        font: handwriting,
        color: black,
      })
      leftY -= 15.5
    }
    const teacherDept = formatDepartmentHeading(deptShort)
    for (const line of wrapText(teacherDept, handwriting, cellBodySize - 1, cellMaxW, isCustomUnicode)) {
      page.drawText(line, {
        x: marginLeft + cellPad,
        y: leftY,
        size: cellBodySize - 1,
        font: handwriting,
        color: black,
      })
      leftY -= 15
    }
    page.drawText('KUET, Khulna', {
      x: marginLeft + cellPad,
      y: leftY,
      size: cellBodySize - 0.8,
      font: regular,
      color: black,
    })
    leftY -= 22
  }

  drawTeacherBlock(data.teacherName, data.teacherDesignation, data.teacherDepartmentShort)
  if (data.secondTeacherName.trim()) {
    drawTeacherBlock(
      data.secondTeacherName,
      data.secondTeacherDesignation,
      data.secondTeacherDepartmentShort,
    )
  }

  // Right Column: Submitted By (Uniform Left Alignment for Name, Dept, Roll, Year, Term, Section/Group)
  const rightX = midX + cellPad
  const rightColonX = rightX + 58
  const rightValX = rightColonX + 8
  const rightValMaxW = midX + colW - cellPad - rightValX
  let rightY = tableTopY - 24

  page.drawText('Submitted By:', {
    x: rightX,
    y: rightY,
    size: cellHeadingSize,
    font: bold,
    color: black,
  })
  rightY -= 24

  const studentRows: [string, string, boolean][] = [
    ['Name', cleanText(data.studentName, isCustomUnicode), true],
    ['Roll', cleanText(data.studentRoll, isCustomUnicode), true],
    ['Year', cleanText(data.year, isCustomUnicode), false],
    ['Semester', cleanText(data.term, isCustomUnicode), false],
  ]
  if (data.studentSection.trim()) {
    studentRows.push(['Section', cleanText(data.studentSection, isCustomUnicode), false])
  }
  if (data.studentGroup.trim()) {
    studentRows.push(['Group', cleanText(data.studentGroup, isCustomUnicode), false])
  }

  for (const [label, val, isBoldVal] of studentRows) {
    if (rightY < tableBottomY + 34) break
    page.drawText(label, {
      x: rightX,
      y: rightY,
      size: cellBodySize,
      font: regular,
      color: black,
    })
    page.drawText(':', {
      x: rightColonX,
      y: rightY,
      size: cellBodySize,
      font: regular,
      color: black,
    })
    if (val) {
      const valFont = isBoldVal ? handwritingBold : handwriting
      const valSize = cellBodySize - 0.6
      const wrappedVal = wrapText(val, valFont, valSize, rightValMaxW, isCustomUnicode)
      if (wrappedVal.length > 0) {
        page.drawText(wrappedVal[0], {
          x: rightValX,
          y: rightY,
          size: valSize,
          font: valFont,
          color: black,
        })
        for (let i = 1; i < Math.min(wrappedVal.length, 2); i++) {
          rightY -= 15
          page.drawText(wrappedVal[i], {
            x: rightValX,
            y: rightY,
            size: valSize,
            font: valFont,
            color: black,
          })
        }
      }
    }
    rightY -= 20
  }

  // Department cleanly left-aligned right below student fields
  rightY -= 2
  const studentDept = formatDepartmentHeading(data.departmentShort)
  for (const line of wrapText(studentDept, regular, cellBodySize - 0.8, cellMaxW, isCustomUnicode)) {
    if (rightY < tableBottomY + 12) break
    page.drawText(line, {
      x: rightX,
      y: rightY,
      size: cellBodySize - 0.8,
      font: regular,
      color: black,
    })
    rightY -= 15
  }
}

export async function generateTopsheetPdfBytes(data: TopsheetFormData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  const dept = getDepartmentByShort(data.departmentShort)
  pdfDoc.setTitle(
    data.template === 'sessional'
      ? `KUET Sessional Report - ${dept.short}`
      : `KUET Assignment Cover - ${dept.short}`,
  )
  pdfDoc.setCreator('PrintKloud (printkloud.me)')

  // Standard A4 portrait in points (210mm x 297mm)
  const page = pdfDoc.addPage([595.28, 841.89])
  const [fonts, kuetLogoBytes] = await Promise.all([
    embedClassySerifFonts(pdfDoc),
    fetchPublicAsset('/kuet-logo.png'),
  ])

  if (data.template === 'sessional') {
    await drawSessionalReportPdf(pdfDoc, page, data, fonts, kuetLogoBytes)
  } else {
    await drawAssignmentCoverPdf(pdfDoc, page, data, fonts, kuetLogoBytes)
  }

  // Subtle 30% transparent PrintKloud logo at bottom-right corner
  await drawPrintKloudWatermark(pdfDoc, page)

  return pdfDoc.save()
}

export async function generateTopsheetPdfFile(data: TopsheetFormData): Promise<File> {
  const bytes = await generateTopsheetPdfBytes(data)
  const deptShort = getDepartmentByShort(data.departmentShort).short
  const courseSlug = cleanText(data.courseNo, false).replace(/[^A-Za-z0-9_-]+/g, '-')
  const suffix = courseSlug ? `-${courseSlug}` : ''
  const filename =
    data.template === 'sessional'
      ? `KUET-Sessional-Report-${deptShort}${suffix}.pdf`
      : `KUET-Assignment-Cover-${deptShort}${suffix}.pdf`

  return new File([bytes as BlobPart], filename, { type: 'application/pdf' })
}
