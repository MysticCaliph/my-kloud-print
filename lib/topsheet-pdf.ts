import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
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
  documentLabel: string // e.g. 'Assignment No.' | 'Lab Report No.' | 'Report No.'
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
  documentLabel: 'Assignment No.',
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

// Sanitize non-WinAnsi characters so pdf-lib standard fonts never throw
function safeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatDisplayDate(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  // Convert HTML date input YYYY-MM-DD to readable DD/MM/YYYY
  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`
  }
  return safeWinAnsi(trimmed)
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = safeWinAnsi(text)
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
      // Hard-break single overly long token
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
  kuetLogoBytes: Uint8Array | null,
) {
  const { width, height } = page.getSize() // 595.28 x 841.89 (A4)
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman)
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold)
  const timesBoldItalic = await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic)
  const black = rgb(0, 0, 0)

  const marginLeft = 64
  const marginRight = width - 64
  const contentWidth = marginRight - marginLeft

  // 1. Header: KUET Crest (Left) + Bold University Title (Right)
  const headerTopY = height - 64
  const crestW = 54
  const crestH = 61
  const crestX = marginLeft + 26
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
  const titleAreaWidth = marginRight - titleAreaLeft - 14
  const uniLine1 = 'Khulna University of'
  const uniLine2 = 'Engineering & Technology'
  const uniSize = 20

  const line1W = timesBold.widthOfTextAtSize(uniLine1, uniSize)
  const line2W = timesBold.widthOfTextAtSize(uniLine2, uniSize)

  page.drawText(uniLine1, {
    x: titleAreaLeft + (titleAreaWidth - line1W) / 2,
    y: headerTopY - 22,
    size: uniSize,
    font: timesBold,
    color: black,
  })
  page.drawText(uniLine2, {
    x: titleAreaLeft + (titleAreaWidth - line2W) / 2,
    y: headerTopY - 47,
    size: uniSize,
    font: timesBold,
    color: black,
  })

  // 2. Centered Boxed Title: SESSIONAL REPORT
  const headingText = safeWinAnsi(data.sessionalHeading || 'SESSIONAL REPORT').toUpperCase()
  const headingSize = 12.5
  const headingW = timesBold.widthOfTextAtSize(headingText, headingSize)
  const boxW = Math.max(170, headingW + 34)
  const boxH = 22
  const boxX = (width - boxW) / 2
  const boxY = height - 168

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
    y: boxY + 6.5,
    size: headingSize,
    font: timesBold,
    color: black,
  })

  // 3. Underlined Form Fields matching Official KUET Sessional Report
  const fieldSize = 12
  let y = height - 214

  // Row 1: Department of ... (left) & Course No. _____ (right)
  const deptText = safeWinAnsi(formatDepartmentHeading(data.departmentShort))
  const courseLabel = 'Course No.'
  const courseNoVal = safeWinAnsi(data.courseNo)
  const courseFieldWidth = 112
  const courseLabelW = times.widthOfTextAtSize(courseLabel, fieldSize)
  const courseStartX = marginRight - courseFieldWidth - courseLabelW - 4

  // Trim/shrink department text if exceptionally long so it never collides with Course No.
  const maxDeptW = courseStartX - marginLeft - 14
  let deptSize = fieldSize
  while (deptSize > 9.5 && times.widthOfTextAtSize(deptText, deptSize) > maxDeptW) {
    deptSize -= 0.4
  }
  page.drawText(deptText, {
    x: marginLeft,
    y,
    size: deptSize,
    font: times,
    color: black,
  })

  page.drawText(courseLabel, {
    x: courseStartX,
    y,
    size: fieldSize,
    font: times,
    color: black,
  })
  const courseLineStartX = courseStartX + courseLabelW + 5
  page.drawLine({
    start: { x: courseLineStartX, y: y - 2 },
    end: { x: marginRight, y: y - 2 },
    thickness: 0.75,
    color: black,
  })
  if (courseNoVal) {
    page.drawText(courseNoVal, {
      x: courseLineStartX + 4,
      y: y + 1,
      size: fieldSize,
      font: timesBold,
      color: black,
      maxWidth: marginRight - courseLineStartX - 6,
    })
  }

  // Row 2: Experiment No. _____________________
  y -= 28
  const expNoLabel = 'Experiment No.'
  const expNoLabelW = times.widthOfTextAtSize(expNoLabel, fieldSize)
  const expNoLineStartX = marginLeft + expNoLabelW + 6
  const expNoLineEndX = marginLeft + contentWidth * 0.56

  page.drawText(expNoLabel, {
    x: marginLeft,
    y,
    size: fieldSize,
    font: times,
    color: black,
  })
  page.drawLine({
    start: { x: expNoLineStartX, y: y - 2 },
    end: { x: expNoLineEndX, y: y - 2 },
    thickness: 0.75,
    color: black,
  })
  const expNoVal = safeWinAnsi(data.experimentNo)
  if (expNoVal) {
    page.drawText(expNoVal, {
      x: expNoLineStartX + 6,
      y: y + 1,
      size: fieldSize,
      font: timesBold,
      color: black,
    })
  }

  // Row 3 & 4: Name of the Experiment __________________________________
  y -= 28
  const expNameLabel = 'Name of the Experiment'
  const expNameLabelW = times.widthOfTextAtSize(expNameLabel, fieldSize)
  const expNameLine1StartX = marginLeft + expNameLabelW + 6
  const expNameLine1Width = marginRight - expNameLine1StartX

  page.drawText(expNameLabel, {
    x: marginLeft,
    y,
    size: fieldSize,
    font: times,
    color: black,
  })
  page.drawLine({
    start: { x: expNameLine1StartX, y: y - 2 },
    end: { x: marginRight, y: y - 2 },
    thickness: 0.75,
    color: black,
  })

  // Second full-width underline for long experiment names
  const line2Y = y - 24
  page.drawLine({
    start: { x: marginLeft, y: line2Y - 2 },
    end: { x: marginRight, y: line2Y - 2 },
    thickness: 0.75,
    color: black,
  })

  const expNameClean = safeWinAnsi(data.experimentName)
  if (expNameClean) {
    const words = expNameClean.split(' ')
    let firstLine = ''
    let idx = 0
    while (idx < words.length) {
      const candidate = firstLine ? `${firstLine} ${words[idx]}` : words[idx]
      if (timesBold.widthOfTextAtSize(candidate, fieldSize) <= expNameLine1Width - 8) {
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
      y: y + 1,
      size: fieldSize,
      font: timesBold,
      color: black,
    })

    if (idx < words.length) {
      const remainder = words.slice(idx).join(' ')
      const wrappedRest = wrapText(remainder, timesBold, fieldSize, contentWidth - 8)
      if (wrappedRest[0]) {
        page.drawText(wrappedRest[0], {
          x: marginLeft + 4,
          y: line2Y + 1,
          size: fieldSize,
          font: timesBold,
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
    size: 13,
    font: timesBoldItalic,
    color: black,
  })

  // 5. Bottom Metadata Block (Left: Dates | Right: Student Info)
  const metaSize = 11.5
  const rightColX = width / 2 + 12
  const rightValX = rightColX + 68
  const rightStartY = 216
  const rowGap = 24

  const rightRows: [string, string][] = [
    ['Name', safeWinAnsi(data.studentName)],
    ['Roll No.', safeWinAnsi(data.studentRoll)],
    ['Group No.', safeWinAnsi(data.studentGroup)],
    ['Year', safeWinAnsi(data.year)],
    ['Semester', safeWinAnsi(data.term)],
  ]

  rightRows.forEach(([label, val], i) => {
    const rowY = rightStartY - i * rowGap
    page.drawText(label, {
      x: rightColX,
      y: rowY,
      size: metaSize,
      font: times,
      color: black,
    })
    if (val) {
      page.drawText(`:  ${val}`, {
        x: rightValX,
        y: rowY,
        size: metaSize,
        font: timesBold,
        color: black,
        maxWidth: marginRight - rightValX,
      })
    }
  })

  // Bottom-left: Date of Performance & Date of Submission aligned with Year & Semester
  const leftValX = marginLeft + 108
  const perfY = rightStartY - 3 * rowGap
  const subY = rightStartY - 4 * rowGap
  const perfDate = formatDisplayDate(data.dateOfPerformance)
  const subDate = formatDisplayDate(data.submissionDate)

  page.drawText('Date of Performance', {
    x: marginLeft,
    y: perfY,
    size: metaSize,
    font: times,
    color: black,
  })
  if (perfDate) {
    page.drawText(`: ${perfDate}`, {
      x: leftValX,
      y: perfY,
      size: metaSize,
      font: timesBold,
      color: black,
    })
  }

  page.drawText('Date of Submission', {
    x: marginLeft,
    y: subY,
    size: metaSize,
    font: times,
    color: black,
  })
  if (subDate) {
    page.drawText(`: ${subDate}`, {
      x: leftValX,
      y: subY,
      size: metaSize,
      font: timesBold,
      color: black,
    })
  }
}

async function drawAssignmentCoverPdf(
  pdfDoc: PDFDocument,
  page: PDFPage,
  data: TopsheetFormData,
  kuetLogoBytes: Uint8Array | null,
) {
  const { width, height } = page.getSize() // 595.28 x 841.89 (A4)
  const times = await pdfDoc.embedFont(StandardFonts.TimesRoman)
  const timesBold = await pdfDoc.embedFont(StandardFonts.TimesRomanBold)
  const black = rgb(0, 0, 0)

  const marginLeft = 68
  const marginRight = width - 68
  const contentWidth = marginRight - marginLeft

  // 1. Centered KUET Crest at Top
  const crestW = 68
  const crestH = 77
  const crestY = height - 134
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

  // 2. Centered University Name
  const uniSize = 23
  const uniLine1 = 'Khulna University of'
  const uniLine2 = 'Engineering & Technology'
  const u1W = timesBold.widthOfTextAtSize(uniLine1, uniSize)
  const u2W = timesBold.widthOfTextAtSize(uniLine2, uniSize)

  page.drawText(uniLine1, {
    x: (width - u1W) / 2,
    y: height - 172,
    size: uniSize,
    font: timesBold,
    color: black,
  })
  page.drawText(uniLine2, {
    x: (width - u2W) / 2,
    y: height - 202,
    size: uniSize,
    font: timesBold,
    color: black,
  })

  // 3. Centered Department Subtitle
  const deptLabel = `Department: ${formatDepartmentHeading(data.departmentShort)}`
  const deptLines = wrapText(deptLabel, times, 14.5, contentWidth)
  let y = height - 242
  for (const line of deptLines) {
    const lw = times.widthOfTextAtSize(line, 14.5)
    page.drawText(line, {
      x: (width - lw) / 2,
      y,
      size: 14.5,
      font: times,
      color: black,
    })
    y -= 20
  }

  // 4. Left-aligned Course & Assignment Details
  y -= 18
  const detailSize = 13.5
  const labelText = safeWinAnsi(data.documentLabel || 'Assignment No.')
  const detailRows: [string, string][] = [
    ['Course Title:', safeWinAnsi(data.courseTitle)],
    ['Course No.:', safeWinAnsi(data.courseNo)],
    [labelText.endsWith(':') ? labelText : `${labelText}:`, safeWinAnsi(data.assignmentNo)],
    ['Topic:', safeWinAnsi(data.topic)],
    ['Submission Date:', formatDisplayDate(data.submissionDate)],
  ]

  for (const [label, value] of detailRows) {
    const labelW = timesBold.widthOfTextAtSize(label, detailSize)
    page.drawText(label, {
      x: marginLeft,
      y,
      size: detailSize,
      font: timesBold,
      color: black,
    })

    if (value) {
      const valX = marginLeft + labelW + 8
      const availW = marginRight - valX
      const wrapped = wrapText(value, times, detailSize, availW)
      if (wrapped.length > 0) {
        page.drawText(wrapped[0], {
          x: valX,
          y,
          size: detailSize,
          font: times,
          color: black,
        })
        for (let i = 1; i < Math.min(wrapped.length, 3); i++) {
          y -= 18
          page.drawText(wrapped[i], {
            x: marginLeft + 14,
            y,
            size: detailSize,
            font: times,
            color: black,
          })
        }
      }
    }
    y -= 28
  }

  // 5. Two-Column Bordered Table: Submitted To | Submitted By (Guaranteed 1 Page!)
  const tableTopY = Math.min(y - 14, 345)
  const tableBottomY = 78
  const tableHeight = tableTopY - tableBottomY
  const colW = contentWidth / 2
  const midX = marginLeft + colW

  // Outer rectangle + vertical divider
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
  const cellHeadingSize = 14
  const cellBodySize = 12.5

  // Left Column: Submitted To
  let leftY = tableTopY - 24
  page.drawText('Submitted To:', {
    x: marginLeft + cellPad,
    y: leftY,
    size: cellHeadingSize,
    font: timesBold,
    color: black,
  })
  leftY -= 24

  const drawTeacherBlock = (name: string, designation: string, deptShort: string) => {
    const cleanName = safeWinAnsi(name)
    if (!cleanName) return
    for (const line of wrapText(cleanName, timesBold, cellBodySize, cellMaxW)) {
      page.drawText(line, {
        x: marginLeft + cellPad,
        y: leftY,
        size: cellBodySize,
        font: timesBold,
        color: black,
      })
      leftY -= 17
    }
    const cleanDesig = safeWinAnsi(designation)
    if (cleanDesig) {
      page.drawText(cleanDesig, {
        x: marginLeft + cellPad,
        y: leftY,
        size: cellBodySize - 0.5,
        font: times,
        color: black,
      })
      leftY -= 16
    }
    const teacherDept = formatDepartmentHeading(deptShort)
    for (const line of wrapText(teacherDept, times, cellBodySize - 1, cellMaxW)) {
      page.drawText(line, {
        x: marginLeft + cellPad,
        y: leftY,
        size: cellBodySize - 1,
        font: times,
        color: black,
      })
      leftY -= 15.5
    }
    page.drawText('KUET, Khulna', {
      x: marginLeft + cellPad,
      y: leftY,
      size: cellBodySize - 1,
      font: times,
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

  // Right Column: Submitted By
  let rightY = tableTopY - 24
  page.drawText('Submitted By:', {
    x: midX + cellPad,
    y: rightY,
    size: cellHeadingSize,
    font: timesBold,
    color: black,
  })
  rightY -= 24

  const studentNameClean = safeWinAnsi(data.studentName)
  if (studentNameClean) {
    for (const line of wrapText(studentNameClean, timesBold, 13, cellMaxW)) {
      const lw = timesBold.widthOfTextAtSize(line, 13)
      page.drawText(line, {
        x: midX + (colW - lw) / 2,
        y: rightY,
        size: 13,
        font: timesBold,
        color: black,
      })
      rightY -= 18
    }
  }

  const studentDept = formatDepartmentHeading(data.departmentShort)
  for (const line of wrapText(studentDept, times, 12, cellMaxW)) {
    const lw = times.widthOfTextAtSize(line, 12)
    page.drawText(line, {
      x: midX + (colW - lw) / 2,
      y: rightY,
      size: 12,
      font: times,
      color: black,
    })
    rightY -= 16.5
  }

  rightY -= 6
  const rollClean = safeWinAnsi(data.studentRoll)
  const rollText = `Roll: ${rollClean || '________'}`
  const rollW = timesBold.widthOfTextAtSize(rollText, 13)
  page.drawText(rollText, {
    x: midX + (colW - rollW) / 2,
    y: rightY,
    size: 13,
    font: timesBold,
    color: black,
  })
  rightY -= 22

  const rightMetaRows: [string, string][] = [
    ['Year:', safeWinAnsi(data.year)],
    ['Term:', safeWinAnsi(data.term)],
  ]
  if (data.studentSection.trim()) {
    rightMetaRows.push(['Section:', safeWinAnsi(data.studentSection)])
  }
  if (data.studentGroup.trim()) {
    rightMetaRows.push(['Group:', safeWinAnsi(data.studentGroup)])
  }

  for (const [label, val] of rightMetaRows) {
    if (rightY < tableBottomY + 12) break
    page.drawText(`${label} ${val}`, {
      x: midX + cellPad,
      y: rightY,
      size: 12.5,
      font: times,
      color: black,
    })
    rightY -= 19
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
  const kuetLogoBytes = await fetchPublicAsset('/kuet-logo.png')

  if (data.template === 'sessional') {
    await drawSessionalReportPdf(pdfDoc, page, data, kuetLogoBytes)
  } else {
    await drawAssignmentCoverPdf(pdfDoc, page, data, kuetLogoBytes)
  }

  // Subtle 30% transparent PrintKloud logo at bottom-right corner
  await drawPrintKloudWatermark(pdfDoc, page)

  return pdfDoc.save()
}

export async function generateTopsheetPdfFile(data: TopsheetFormData): Promise<File> {
  const bytes = await generateTopsheetPdfBytes(data)
  const deptShort = getDepartmentByShort(data.departmentShort).short
  const courseSlug = safeWinAnsi(data.courseNo).replace(/[^A-Za-z0-9_-]+/g, '-')
  const suffix = courseSlug ? `-${courseSlug}` : ''
  const filename =
    data.template === 'sessional'
      ? `KUET-Sessional-Topsheet-${deptShort}${suffix}.pdf`
      : `KUET-Assignment-Topsheet-${deptShort}${suffix}.pdf`

  return new File([bytes as BlobPart], filename, { type: 'application/pdf' })
}
