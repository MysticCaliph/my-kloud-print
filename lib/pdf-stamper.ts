import {
  PDFDocument,
  StandardFonts,
  degrees,
  rgb,
  type PDFFont,
  type PDFImage,
  type PDFPage,
} from 'pdf-lib'
import QRCode from 'qrcode'
import {
  calculateDeliveryFeePoisha,
  calculatePrintCostPoisha,
  normalizeSlidesPerPage,
  type PaperSize,
} from '@/lib/print'

export interface OfficialReceiptData {
  order_token: string
  customer_name?: string
  customer_phone?: string
  customer_info?: string
  upload_method?: 'DIRECT' | 'WHATSAPP' | 'TELEGRAM' | string
  paper_size?: 'A4' | 'Legal' | 'LEGAL' | string
  print_side?: 'Single' | 'Duplex' | 'SINGLE' | 'DUPLEX' | string
  slides_per_page?: number
  page_count: number
  total_pages?: number
  copies: number
  total_price?: number
  total_cost_poisha?: number | bigint
  promo_code?: string | null
  discount_percent?: number
  discount_poisha?: number | bigint
  admin_discount_poisha?: number | bigint
  admin_discount_label?: string | null
  delivery_option?: string | null
  delivery_address?: string | null
  delivery_notes?: string | null
  created_at: string
  job_title?: string
  print_type?: string
  logo_bytes?: Uint8Array
  seal_bytes?: Uint8Array
}

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

function formatReceiptDate(dateStr: string): string {
  const date = new Date(dateStr)
  if (Number.isNaN(date.getTime())) {
    const now = new Date()
    return `${now.getDate()} ${MONTH_NAMES[now.getMonth()]}, ${now.getFullYear()}`
  }
  return `${date.getDate()} ${MONTH_NAMES[date.getMonth()]}, ${date.getFullYear()}`
}

function parseCustomerFields(data: OfficialReceiptData): { name: string; phone: string } {
  let name = data.customer_name?.trim() || ''
  let phone = data.customer_phone?.trim() || ''

  if ((!name || !phone) && data.customer_info) {
    const info = data.customer_info.trim()
    const dashParts = info.split(/\s+-\s+/)
    if (dashParts.length >= 2) {
      if (!name) name = dashParts[0].trim()
      if (!phone) phone = dashParts.slice(1).join(' - ').trim()
    } else {
      const parenMatch = info.match(/^(.+?)\s*\(([^)]+)\)$/)
      if (parenMatch) {
        if (!name) name = parenMatch[1].trim()
        if (!phone) phone = parenMatch[2].trim()
      } else if (!name) {
        name = info
      }
    }
  }

  return {
    name: name || 'Walk-in / Guest',
    phone: phone || 'N/A',
  }
}

async function generateQrPngBuffer(payload: string): Promise<Uint8Array> {
  if (typeof QRCode.toBuffer === 'function') {
    const buffer = await QRCode.toBuffer(payload, {
      type: 'png',
      width: 180,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#000000',
        light: '#FFFFFF',
      },
    })
    return new Uint8Array(buffer)
  }

  const dataUrl = await QRCode.toDataURL(payload, {
    type: 'image/png',
    width: 180,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#000000',
      light: '#FFFFFF',
    },
  })
  const base64 = dataUrl.split(',')[1] ?? ''
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(base64, 'base64'))
  }
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

async function resolveLogoBytes(provided?: Uint8Array): Promise<Uint8Array | null> {
  if (provided && provided.byteLength > 0) {
    return provided
  }
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    for (const url of ['/logo.jpg', '/icon.jpg']) {
      try {
        const res = await fetch(url)
        if (res.ok) {
          const buf = await res.arrayBuffer()
          if (buf.byteLength > 0) return new Uint8Array(buf)
        }
      } catch {
        // Ignore and try next candidate
      }
    }
  }
  return null
}

async function resolveSealBytes(provided?: Uint8Array): Promise<Uint8Array | null> {
  if (provided && provided.byteLength > 0) {
    return provided
  }
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    try {
      const res = await fetch('/paid-seal-watermark.png')
      if (res.ok) {
        const buf = await res.arrayBuffer()
        if (buf.byteLength > 0) return new Uint8Array(buf)
      }
    } catch {
      // Ignore and fall back to vector watermark seal
    }
  }
  return null
}

async function embedLogoImage(pdfDoc: PDFDocument, bytes: Uint8Array | null): Promise<PDFImage | null> {
  if (!bytes || bytes.byteLength < 4) return null
  try {
    if (bytes[0] === 0x89 && bytes[1] === 0x50) {
      return await pdfDoc.embedPng(bytes)
    }
    if (bytes[0] === 0xff && bytes[1] === 0xd8) {
      return await pdfDoc.embedJpg(bytes)
    }
    return await pdfDoc.embedPng(bytes)
  } catch {
    try {
      return await pdfDoc.embedJpg(bytes)
    } catch {
      return null
    }
  }
}

interface ComputedOrderBreakdown {
  customerName: string
  customerPhone: string
  tokenDisplay: string
  uploadMethodDisplay: string
  paperAndSideDisplay: string
  pagesAndCopiesDisplay: string
  totalPagesVal: number
  copiesVal: number
  effectiveOrderAmountPoisha: number
  discountPoisha: number
  adminDiscountPoisha: number
  adminDiscountLabel: string | null
  effectiveDeliveryPoisha: number
  totalPoisha: number
  orderAmountTk: string
  discountTk: string
  adminDiscountTk: string
  deliveryFeeTk: string
  totalTk: string
  formattedOrderDate: string
  deliveryPlaceDisplay: string
  printingNotesDisplay: string
  promoCode: string | null
  discountPercent: number
}

function computeOrderBreakdown(data: OfficialReceiptData): ComputedOrderBreakdown {
  const { name: customerName, phone: customerPhone } = parseCustomerFields(data)
  const tokenDisplay = data.order_token || 'N/A'
  const uploadMethodDisplay =
    data.upload_method?.toUpperCase() || (data.job_title?.includes('Manual') ? 'MANUAL' : 'DIRECT')
  const paperDisplay: PaperSize =
    data.paper_size?.toUpperCase() === 'LEGAL' ? 'Legal' : 'A4'
  const sideDisplay =
    data.print_side?.toUpperCase() === 'DUPLEX' ? 'Duplex' : 'Single'
  const slidesPerPage = normalizeSlidesPerPage(data.slides_per_page ?? 1)
  const paperAndSideDisplay =
    slidesPerPage > 1
      ? `${paperDisplay} (${sideDisplay}, ${slidesPerPage}/pg)`
      : `${paperDisplay} (${sideDisplay})`
  const totalPagesVal = Math.max(1, Number(data.total_pages ?? data.page_count ?? 1))
  const copiesVal = Math.max(1, Number(data.copies || 1))
  const pagesAndCopiesDisplay = `${totalPagesVal}p x ${copiesVal}`

  const totalPoisha =
    data.total_cost_poisha != null
      ? Number(data.total_cost_poisha)
      : Math.round(Number(data.total_price ?? 0) * 100)

  const computedPrintPoisha = calculatePrintCostPoisha(
    totalPagesVal,
    paperDisplay,
    sideDisplay === 'Duplex' ? 'DUPLEX' : 'SINGLE',
    copiesVal,
    slidesPerPage,
  )

  const computedDeliveryPoisha =
    data.delivery_option != null
      ? calculateDeliveryFeePoisha(totalPagesVal, copiesVal, data.delivery_option, slidesPerPage)
      : Math.max(0, totalPoisha - computedPrintPoisha)

  const discountPoisha = Math.max(0, Number(data.discount_poisha ?? 0))
  const adminDiscountPoisha = Math.max(0, Number(data.admin_discount_poisha ?? 0))
  const adminDiscountLabel = data.admin_discount_label?.trim() || null
  const totalAllDiscountsPoisha = discountPoisha + adminDiscountPoisha
  const effectiveDeliveryPoisha =
    computedDeliveryPoisha > 0
      ? computedDeliveryPoisha
      : Math.max(0, totalPoisha + totalAllDiscountsPoisha - computedPrintPoisha)

  const effectiveOrderAmountPoisha = Math.max(
    0,
    totalPoisha + totalAllDiscountsPoisha - effectiveDeliveryPoisha,
  )

  return {
    customerName,
    customerPhone,
    tokenDisplay,
    uploadMethodDisplay,
    paperAndSideDisplay,
    pagesAndCopiesDisplay,
    totalPagesVal,
    copiesVal,
    effectiveOrderAmountPoisha,
    discountPoisha,
    adminDiscountPoisha,
    adminDiscountLabel,
    effectiveDeliveryPoisha,
    totalPoisha,
    orderAmountTk: (effectiveOrderAmountPoisha / 100).toFixed(2),
    discountTk: (discountPoisha / 100).toFixed(2),
    adminDiscountTk: (adminDiscountPoisha / 100).toFixed(2),
    deliveryFeeTk: (effectiveDeliveryPoisha / 100).toFixed(2),
    totalTk: (totalPoisha / 100).toFixed(2),
    formattedOrderDate: formatReceiptDate(data.created_at),
    deliveryPlaceDisplay:
      data.delivery_address?.trim() || data.delivery_option?.trim() || 'Standard / Counter',
    printingNotesDisplay: data.delivery_notes?.trim() || '',
    promoCode: data.promo_code?.trim() || null,
    discountPercent: Number(data.discount_percent ?? 0),
  }
}

function fitTextToWidth(val: string, font: PDFFont, size: number, maxW: number): string {
  const clean = val.replace(/[\r\n]+/g, ' ').trim()
  if (font.widthOfTextAtSize(clean, size) <= maxW) return clean
  const ellipsis = '...'
  let trimmed = clean
  while (trimmed.length > 1 && font.widthOfTextAtSize(`${trimmed}${ellipsis}`, size) > maxW) {
    trimmed = trimmed.slice(0, -1)
  }
  return `${trimmed}${ellipsis}`
}

async function drawReceiptChrome({
  pdfDoc,
  page,
  width,
  height,
  marginLeft,
  marginRight,
  footerLineY,
  estimatedTableBottomY,
  titleText,
  qrPayload,
  logoBytesInput,
  sealBytesInput,
  courier,
  courierBold,
}: {
  pdfDoc: PDFDocument
  page: PDFPage
  width: number
  height: number
  marginLeft: number
  marginRight: number
  footerLineY: number
  estimatedTableBottomY: number
  titleText: string
  qrPayload: string
  logoBytesInput?: Uint8Array
  sealBytesInput?: Uint8Array
  courier: PDFFont
  courierBold: PDFFont
}) {
  const black = rgb(0, 0, 0)
  const darkGray = rgb(0.18, 0.18, 0.18)
  const white = rgb(1, 1, 1)

  // Clean white receipt slip background
  page.drawRectangle({
    x: 0,
    y: 0,
    width,
    height,
    color: white,
  })

  // Outer receipt slip border
  page.drawRectangle({
    x: 10,
    y: 10,
    width: width - 20,
    height: height - 20,
    borderColor: black,
    borderWidth: 0.8,
  })

  // 0. Background Punched Seal Watermark in Lower Part (drawn before table & footer so lines/text stay crisp on top)
  const sealBytes = await resolveSealBytes(sealBytesInput)
  const sealImage = await embedLogoImage(pdfDoc, sealBytes)
  const lowerZoneHeight = Math.max(0, estimatedTableBottomY - footerLineY)
  const sealSize = 196
  const sealX = (width - sealSize) / 2
  const sealY = Math.max(footerLineY + 6, footerLineY + (lowerZoneHeight - sealSize) / 2)

  if (sealImage) {
    page.drawImage(sealImage, {
      x: sealX,
      y: sealY,
      width: sealSize,
      height: sealSize,
      opacity: 0.28,
    })
  } else {
    const stampCenterX = width / 2
    const stampCenterY = sealY + sealSize / 2
    page.drawCircle({
      x: stampCenterX,
      y: stampCenterY,
      size: 62,
      borderColor: black,
      borderWidth: 2,
      borderOpacity: 0.22,
    })
    page.drawCircle({
      x: stampCenterX,
      y: stampCenterY,
      size: 54,
      borderColor: black,
      borderWidth: 1,
      borderDashArray: [2, 2],
      borderOpacity: 0.22,
    })
    page.drawText('PAID', {
      x: stampCenterX - 24,
      y: stampCenterY - 9,
      size: 20,
      font: courierBold,
      color: black,
      opacity: 0.22,
      rotate: degrees(12),
    })
  }

  // 1. Top-Left Brand Name & Logo
  const logoBytes = await resolveLogoBytes(logoBytesInput)
  const logoImage = await embedLogoImage(pdfDoc, logoBytes)

  const logoSize = 36
  const logoX = marginLeft
  const logoY = height - 64

  if (logoImage) {
    page.drawImage(logoImage, {
      x: logoX,
      y: logoY,
      width: logoSize,
      height: logoSize,
    })
  } else {
    page.drawCircle({
      x: logoX + logoSize / 2,
      y: logoY + logoSize / 2,
      size: logoSize / 2 - 1,
      borderColor: black,
      borderWidth: 1.2,
    })
    const pkFallback = 'PK'
    const pkWidth = courierBold.widthOfTextAtSize(pkFallback, 11)
    page.drawText(pkFallback, {
      x: logoX + (logoSize - pkWidth) / 2,
      y: logoY + 13,
      size: 11,
      font: courierBold,
      color: black,
    })
  }

  page.drawText('PrintKloud', {
    x: logoX + logoSize + 9,
    y: logoY + 19,
    size: 16,
    font: courierBold,
    color: black,
  })

  page.drawText('printkloud.me', {
    x: logoX + logoSize + 9,
    y: logoY + 6,
    size: 8,
    font: courier,
    color: darkGray,
  })

  // 2. Top-Right QR Code
  const qrPngBytes = await generateQrPngBuffer(qrPayload)
  const qrImage = await pdfDoc.embedPng(qrPngBytes)

  const qrBoxSize = 62
  const qrFramePad = 3
  const qrBoxX = marginRight - qrBoxSize - qrFramePad
  const qrBoxY = height - 90

  page.drawRectangle({
    x: qrBoxX - qrFramePad,
    y: qrBoxY - qrFramePad,
    width: qrBoxSize + qrFramePad * 2,
    height: qrBoxSize + qrFramePad * 2,
    borderColor: black,
    borderWidth: 0.8,
    borderDashArray: [3, 3],
  })

  page.drawImage(qrImage, {
    x: qrBoxX,
    y: qrBoxY,
    width: qrBoxSize,
    height: qrBoxSize,
  })

  const qrCaption = 'SCAN TO VERIFY'
  const qrCaptionSize = 6.2
  const qrCaptionWidth = courierBold.widthOfTextAtSize(qrCaption, qrCaptionSize)
  page.drawText(qrCaption, {
    x: qrBoxX + (qrBoxSize - qrCaptionWidth) / 2,
    y: qrBoxY - 12,
    size: qrCaptionSize,
    font: courierBold,
    color: black,
  })

  // 3. Centered Title
  const titleSize = titleText.length > 10 ? 13 : 14
  const titleWidth = courierBold.widthOfTextAtSize(titleText, titleSize)
  page.drawText(titleText, {
    x: (width - titleWidth) / 2,
    y: height - 116,
    size: titleSize,
    font: courierBold,
    color: black,
  })
}

function drawReceiptFooter({
  page,
  width,
  marginLeft,
  marginRight,
  footerLineY,
  courier,
  courierBold,
}: {
  page: PDFPage
  width: number
  marginLeft: number
  marginRight: number
  footerLineY: number
  courier: PDFFont
  courierBold: PDFFont
}) {
  const black = rgb(0, 0, 0)
  const darkGray = rgb(0.18, 0.18, 0.18)

  page.drawLine({
    start: { x: marginLeft, y: footerLineY },
    end: { x: marginRight, y: footerLineY },
    thickness: 0.75,
    color: black,
    dashArray: [3, 3],
  })

  const footerLine1 = 'This receipt has been generated electronically'
  const footerLine1Size = 8.2
  const footerLine1Width = courier.widthOfTextAtSize(footerLine1, footerLine1Size)
  page.drawText(footerLine1, {
    x: (width - footerLine1Width) / 2,
    y: 39,
    size: footerLine1Size,
    font: courier,
    color: darkGray,
  })

  const footerLine2 = 'Please visit printkloud.me for printing your paper.'
  const footerLine2Size = 8.2
  const footerLine2Width = courierBold.widthOfTextAtSize(footerLine2, footerLine2Size)
  page.drawText(footerLine2, {
    x: (width - footerLine2Width) / 2,
    y: 25,
    size: footerLine2Size,
    font: courierBold,
    color: black,
  })
}

export async function createOfficialReceiptPdfBytes(data: OfficialReceiptData): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create()
  const width = 380
  const height = 720
  const page = pdfDoc.addPage([width, height])

  const courier = await pdfDoc.embedFont(StandardFonts.Courier)
  const courierBold = await pdfDoc.embedFont(StandardFonts.CourierBold)
  const black = rgb(0, 0, 0)

  const marginLeft = 24
  const marginRight = width - 24
  const midX = 176
  const footerLineY = 58

  const drawDashedHLine = (yPos: number, thickness = 0.85) => {
    page.drawLine({
      start: { x: marginLeft, y: yPos },
      end: { x: marginRight, y: yPos },
      thickness,
      color: black,
      dashArray: [3, 3],
    })
  }

  const drawDashedVLine = (yTop: number, yBottom: number) => {
    page.drawLine({
      start: { x: midX, y: yTop },
      end: { x: midX, y: yBottom },
      thickness: 0.8,
      color: black,
      dashArray: [3, 3],
    })
  }

  const info = computeOrderBreakdown(data)

  const customerRows: [string, string][] = [
    ['Customer Name', info.customerName],
    ['Phone Number', info.customerPhone],
  ]

  const orderRows: [string, string][] = [
    ['Service Name', 'PrintKloud (B&W)'],
    ['Order Token', info.tokenDisplay],
    ['Upload Method', info.uploadMethodDisplay],
    ['Paper & Side', info.paperAndSideDisplay],
    ['Pages & Copies', info.pagesAndCopiesDisplay],
    ['Delivery Place', info.deliveryPlaceDisplay],
  ]
  if (info.printingNotesDisplay) {
    orderRows.push(['Printing Notes', info.printingNotesDisplay])
  }

  const paymentRows: [string, string][] = [
    ['PrintKloud Contact', '01518962340'],
    ['Order Date', info.formattedOrderDate],
    ['Order Amount', `BDT ${info.orderAmountTk}`],
  ]
  if (info.discountPoisha > 0) {
    const promoLabel = info.promoCode
      ? `Promo (${info.promoCode} -${info.discountPercent}%)`
      : info.discountPercent > 0
        ? `Special Off (-${info.discountPercent}%)`
        : `Promo Discount`
    paymentRows.push([promoLabel, `-BDT ${info.discountTk}`])
  }
  if (info.adminDiscountPoisha > 0) {
    const cashbackLabel = info.adminDiscountLabel || 'Cashback / Special Off'
    paymentRows.push([cashbackLabel, `-BDT ${info.adminDiscountTk}`])
  }
  paymentRows.push(['Delivery / Service Fee', `BDT ${info.deliveryFeeTk}`])

  const tableStartY = height - 126
  const sectionHeaderHeight = 19
  const rowHeight = 18.5
  const totalRowHeight = 22
  const estimatedTableHeight =
    sectionHeaderHeight * 3 +
    (customerRows.length + orderRows.length + paymentRows.length) * rowHeight +
    totalRowHeight
  const estimatedTableBottomY = tableStartY - estimatedTableHeight

  const qrPayload = `https://printkloud.me/?token=${encodeURIComponent(info.tokenDisplay)}&amount=${encodeURIComponent(info.totalTk)}&verified=true`

  await drawReceiptChrome({
    pdfDoc,
    page,
    width,
    height,
    marginLeft,
    marginRight,
    footerLineY,
    estimatedTableBottomY,
    titleText: 'RECEIPT',
    qrPayload,
    logoBytesInput: data.logo_bytes,
    sealBytesInput: data.seal_bytes,
    courier,
    courierBold,
  })

  let cursorY = tableStartY
  const maxRightColWidth = marginRight - midX - 10

  const drawSection = (title: string, rows: [string, string][], boldValues = false) => {
    drawDashedHLine(cursorY)
    const headerFontSize = 9.2
    const titleWidth = courierBold.widthOfTextAtSize(title, headerFontSize)
    page.drawText(title, {
      x: (width - titleWidth) / 2,
      y: cursorY - 13,
      size: headerFontSize,
      font: courierBold,
      color: black,
    })
    cursorY -= sectionHeaderHeight
    drawDashedHLine(cursorY)

    const rowsStartY = cursorY
    for (let i = 0; i < rows.length; i++) {
      const [label, rawValue] = rows[i]
      const rowTextY = cursorY - 12.5
      const labelFontSize = 8.4
      const valueFontSize = 8.4
      const valueFont = boldValues ? courierBold : courier

      const maxLeftColWidth = midX - marginLeft - 8
      const fittedLabel = fitTextToWidth(label, courier, labelFontSize, maxLeftColWidth)
      page.drawText(fittedLabel, {
        x: marginLeft + 4,
        y: rowTextY,
        size: labelFontSize,
        font: courier,
        color: black,
      })

      const fittedValue = fitTextToWidth(rawValue, valueFont, valueFontSize, maxRightColWidth)
      const valWidth = valueFont.widthOfTextAtSize(fittedValue, valueFontSize)
      page.drawText(fittedValue, {
        x: marginRight - 4 - valWidth,
        y: rowTextY,
        size: valueFontSize,
        font: valueFont,
        color: black,
      })

      cursorY -= rowHeight
      if (i < rows.length - 1) {
        drawDashedHLine(cursorY, 0.55)
      }
    }

    const rowsEndY = cursorY
    drawDashedVLine(rowsStartY, rowsEndY)
  }

  // Section 1: Customer Information
  drawSection('Customer Information', customerRows)

  // Section 2: Order Information
  drawSection('Order Information', orderRows)

  // Section 3: Payment Information
  drawSection('Payment Information', paymentRows)

  // Section 4: Total Row (Between dashed lines)
  drawDashedHLine(cursorY, 1.0)
  const totalRowTopY = cursorY
  const totalLabel = 'Payment Received'
  const totalValue = `BDT ${info.totalTk}`
  const totalFontSize = 9.2

  page.drawText(totalLabel, {
    x: marginLeft + 4,
    y: cursorY - 14.5,
    size: totalFontSize,
    font: courierBold,
    color: black,
  })

  const totalValueWidth = courierBold.widthOfTextAtSize(totalValue, totalFontSize)
  page.drawText(totalValue, {
    x: marginRight - 4 - totalValueWidth,
    y: cursorY - 14.5,
    size: totalFontSize,
    font: courierBold,
    color: black,
  })

  cursorY -= totalRowHeight
  drawDashedVLine(totalRowTopY, cursorY)
  drawDashedHLine(cursorY, 1.0)

  drawReceiptFooter({
    page,
    width,
    marginLeft,
    marginRight,
    footerLineY,
    courier,
    courierBold,
  })

  return pdfDoc.save()
}

export async function createCombinedOfficialReceiptPdfBytes(
  items: OfficialReceiptData[],
): Promise<Uint8Array> {
  if (items.length === 0) {
    throw new Error('At least one order is required to generate a combined receipt.')
  }
  if (items.length === 1) {
    return createOfficialReceiptPdfBytes(items[0])
  }

  const breakdowns = items.map(computeOrderBreakdown)
  const first = items[0]

  const distinctNames = Array.from(
    new Set(breakdowns.map((b) => b.customerName).filter((n) => n && n !== 'Walk-in / Guest')),
  )
  const customerNameDisplay =
    distinctNames.length === 0
      ? breakdowns[0].customerName
      : distinctNames.length === 1
        ? distinctNames[0]
        : `${distinctNames[0]} (+${distinctNames.length - 1} more)`

  const distinctPhones = Array.from(
    new Set(breakdowns.map((b) => b.customerPhone).filter((p) => p && p !== 'N/A')),
  )
  const customerPhoneDisplay =
    distinctPhones.length === 0
      ? breakdowns[0].customerPhone
      : distinctPhones.length === 1
        ? distinctPhones[0]
        : `${distinctPhones[0]} (+${distinctPhones.length - 1} more)`

  const distinctPlaces = Array.from(
    new Set(breakdowns.map((b) => b.deliveryPlaceDisplay).filter(Boolean)),
  )
  const deliveryPlaceSummary =
    distinctPlaces.length === 0 ? 'Standard / Counter' : distinctPlaces.join(', ')

  const distinctDates = Array.from(new Set(breakdowns.map((b) => b.formattedOrderDate)))
  const orderDateSummary =
    distinctDates.length === 1
      ? distinctDates[0]
      : `${distinctDates[0]} - ${distinctDates[distinctDates.length - 1]}`

  const sumOrderAmountPoisha = breakdowns.reduce(
    (sum, b) => sum + b.effectiveOrderAmountPoisha,
    0,
  )
  const sumDiscountPoisha = breakdowns.reduce((sum, b) => sum + b.discountPoisha, 0)
  const sumAdminDiscountPoisha = breakdowns.reduce((sum, b) => sum + b.adminDiscountPoisha, 0)
  const firstAdminLabel =
    breakdowns.find((b) => b.adminDiscountPoisha > 0 && b.adminDiscountLabel)?.adminDiscountLabel ||
    'Cashback / Special Off'
  const sumDeliveryPoisha = breakdowns.reduce((sum, b) => sum + b.effectiveDeliveryPoisha, 0)
  const sumTotalPoisha = breakdowns.reduce((sum, b) => sum + b.totalPoisha, 0)

  const sumOrderAmountTk = (sumOrderAmountPoisha / 100).toFixed(2)
  const sumDiscountTk = (sumDiscountPoisha / 100).toFixed(2)
  const sumAdminDiscountTk = (sumAdminDiscountPoisha / 100).toFixed(2)
  const sumDeliveryTk = (sumDeliveryPoisha / 100).toFixed(2)
  const sumTotalTk = (sumTotalPoisha / 100).toFixed(2)

  const customerRows: [string, string][] = [
    ['Customer Name', customerNameDisplay],
    ['Phone Number', customerPhoneDisplay],
    ['Orders Included', `${items.length} Orders`],
  ]

  const paymentRows: [string, string][] = [
    ['PrintKloud Contact', '01518962340'],
    ['Order Date', orderDateSummary],
    ['Delivery Place', deliveryPlaceSummary],
    ['Orders Subtotal', `BDT ${sumOrderAmountTk}`],
  ]
  if (sumDiscountPoisha > 0) {
    paymentRows.push(['Promo / % Discount', `-BDT ${sumDiscountTk}`])
  }
  if (sumAdminDiscountPoisha > 0) {
    paymentRows.push([firstAdminLabel, `-BDT ${sumAdminDiscountTk}`])
  }
  paymentRows.push(['Delivery / Service Fee', `BDT ${sumDeliveryTk}`])

  // Compute per-order block heights dynamically so long lists expand cleanly
  const itemMetaLines = breakdowns.map((b) => {
    const extras: string[] = []
    if (b.discountPoisha > 0) {
      extras.push(
        b.promoCode ? `Promo ${b.promoCode} (-BDT ${b.discountTk})` : `Off -BDT ${b.discountTk}`,
      )
    }
    if (b.adminDiscountPoisha > 0) {
      extras.push(`Cashback -BDT ${b.adminDiscountTk}`)
    }
    if (b.printingNotesDisplay) {
      extras.push(`Note: ${b.printingNotesDisplay}`)
    }
    return extras.join(' | ')
  })

  const sectionHeaderHeight = 19
  const rowHeight = 18.5
  const totalRowHeight = 22
  const itemBaseHeight = 28
  const itemExtraLineHeight = 10.5
  const ordersBlockHeight = itemMetaLines.reduce(
    (sum, extra) => sum + itemBaseHeight + (extra ? itemExtraLineHeight : 0),
    0,
  )

  const headerReserve = 126
  const footerLineY = 58
  const minLowerSealZone = 216
  const totalTableHeight =
    sectionHeaderHeight * 3 +
    (customerRows.length + paymentRows.length) * rowHeight +
    ordersBlockHeight +
    totalRowHeight

  const width = 380
  const height = Math.max(720, headerReserve + totalTableHeight + minLowerSealZone + footerLineY)

  const pdfDoc = await PDFDocument.create()
  const page = pdfDoc.addPage([width, height])

  const courier = await pdfDoc.embedFont(StandardFonts.Courier)
  const courierBold = await pdfDoc.embedFont(StandardFonts.CourierBold)
  const black = rgb(0, 0, 0)
  const darkGray = rgb(0.22, 0.22, 0.22)

  const marginLeft = 24
  const marginRight = width - 24
  const midX = 176
  const tableStartY = height - headerReserve
  const estimatedTableBottomY = tableStartY - totalTableHeight

  const allTokens = breakdowns.map((b) => b.tokenDisplay)
  const qrTokensSummary =
    allTokens.length <= 6
      ? allTokens.join(',')
      : `${allTokens.slice(0, 6).join(',')},+${allTokens.length - 6}`
  const qrPayload = `https://printkloud.me/?tokens=${encodeURIComponent(qrTokensSummary)}&count=${items.length}&amount=${encodeURIComponent(sumTotalTk)}&verified=true`

  await drawReceiptChrome({
    pdfDoc,
    page,
    width,
    height,
    marginLeft,
    marginRight,
    footerLineY,
    estimatedTableBottomY,
    titleText: 'COMBINED RECEIPT',
    qrPayload,
    logoBytesInput: first.logo_bytes,
    sealBytesInput: first.seal_bytes,
    courier,
    courierBold,
  })

  const drawDashedHLine = (yPos: number, thickness = 0.85) => {
    page.drawLine({
      start: { x: marginLeft, y: yPos },
      end: { x: marginRight, y: yPos },
      thickness,
      color: black,
      dashArray: [3, 3],
    })
  }

  const drawDashedVLine = (yTop: number, yBottom: number) => {
    page.drawLine({
      start: { x: midX, y: yTop },
      end: { x: midX, y: yBottom },
      thickness: 0.8,
      color: black,
      dashArray: [3, 3],
    })
  }

  let cursorY = tableStartY
  const maxRightColWidth = marginRight - midX - 10
  const fullInnerWidth = marginRight - marginLeft - 8

  const drawKeyValueSection = (title: string, rows: [string, string][]) => {
    drawDashedHLine(cursorY)
    const headerFontSize = 9.2
    const titleWidth = courierBold.widthOfTextAtSize(title, headerFontSize)
    page.drawText(title, {
      x: (width - titleWidth) / 2,
      y: cursorY - 13,
      size: headerFontSize,
      font: courierBold,
      color: black,
    })
    cursorY -= sectionHeaderHeight
    drawDashedHLine(cursorY)

    const rowsStartY = cursorY
    for (let i = 0; i < rows.length; i++) {
      const [label, rawValue] = rows[i]
      const rowTextY = cursorY - 12.5
      const fontSize = 8.4

      const maxLeftColWidth = midX - marginLeft - 8
      const fittedLabel = fitTextToWidth(label, courier, fontSize, maxLeftColWidth)
      page.drawText(fittedLabel, {
        x: marginLeft + 4,
        y: rowTextY,
        size: fontSize,
        font: courier,
        color: black,
      })

      const fittedValue = fitTextToWidth(rawValue, courier, fontSize, maxRightColWidth)
      const valWidth = courier.widthOfTextAtSize(fittedValue, fontSize)
      page.drawText(fittedValue, {
        x: marginRight - 4 - valWidth,
        y: rowTextY,
        size: fontSize,
        font: courier,
        color: black,
      })

      cursorY -= rowHeight
      if (i < rows.length - 1) {
        drawDashedHLine(cursorY, 0.55)
      }
    }

    drawDashedVLine(rowsStartY, cursorY)
  }

  // Section 1: Customer Information
  drawKeyValueSection('Customer Information', customerRows)

  // Section 2: Orders List (Itemized)
  drawDashedHLine(cursorY)
  const ordersTitle = `Order Details (${items.length})`
  const ordersTitleWidth = courierBold.widthOfTextAtSize(ordersTitle, 9.2)
  page.drawText(ordersTitle, {
    x: (width - ordersTitleWidth) / 2,
    y: cursorY - 13,
    size: 9.2,
    font: courierBold,
    color: black,
  })
  cursorY -= sectionHeaderHeight
  drawDashedHLine(cursorY)

  for (let i = 0; i < breakdowns.length; i++) {
    const b = breakdowns[i]
    const extraLine = itemMetaLines[i]
    const blockHeight = itemBaseHeight + (extraLine ? itemExtraLineHeight : 0)

    const line1Y = cursorY - 11.5
    const amountStr = `BDT ${b.totalTk}`
    const amountWidth = courierBold.widthOfTextAtSize(amountStr, 8.2)
    const tokenLabel = fitTextToWidth(
      `${i + 1}. ${b.tokenDisplay}`,
      courierBold,
      8.2,
      fullInnerWidth - amountWidth - 10,
    )

    page.drawText(tokenLabel, {
      x: marginLeft + 4,
      y: line1Y,
      size: 8.2,
      font: courierBold,
      color: black,
    })
    page.drawText(amountStr, {
      x: marginRight - 4 - amountWidth,
      y: line1Y,
      size: 8.2,
      font: courierBold,
      color: black,
    })

    const specLine = fitTextToWidth(
      `${b.paperAndSideDisplay} | ${b.pagesAndCopiesDisplay} | ${b.uploadMethodDisplay}`,
      courier,
      7.4,
      fullInnerWidth,
    )
    page.drawText(specLine, {
      x: marginLeft + 4,
      y: line1Y - 11,
      size: 7.4,
      font: courier,
      color: darkGray,
    })

    if (extraLine) {
      const fittedExtra = fitTextToWidth(extraLine, courier, 7.1, fullInnerWidth)
      page.drawText(fittedExtra, {
        x: marginLeft + 4,
        y: line1Y - 21,
        size: 7.1,
        font: courier,
        color: darkGray,
      })
    }

    cursorY -= blockHeight
    if (i < breakdowns.length - 1) {
      drawDashedHLine(cursorY, 0.55)
    }
  }

  // Section 3: Combined Payment Summary
  drawKeyValueSection('Payment Summary', paymentRows)

  // Section 4: Grand Total Row
  drawDashedHLine(cursorY, 1.0)
  const totalRowTopY = cursorY
  const totalLabel = 'Payment Received'
  const totalValue = `BDT ${sumTotalTk}`
  const totalFontSize = 9.2

  page.drawText(totalLabel, {
    x: marginLeft + 4,
    y: cursorY - 14.5,
    size: totalFontSize,
    font: courierBold,
    color: black,
  })

  const totalValueWidth = courierBold.widthOfTextAtSize(totalValue, totalFontSize)
  page.drawText(totalValue, {
    x: marginRight - 4 - totalValueWidth,
    y: cursorY - 14.5,
    size: totalFontSize,
    font: courierBold,
    color: black,
  })

  cursorY -= totalRowHeight
  drawDashedVLine(totalRowTopY, cursorY)
  drawDashedHLine(cursorY, 1.0)

  drawReceiptFooter({
    page,
    width,
    marginLeft,
    marginRight,
    footerLineY,
    courier,
    courierBold,
  })

  return pdfDoc.save()
}

export type EcoSheetLayout = 4 | 6

export interface EcoStampSheetOptions {
  /** Optional 1-indexed slot positions on page 1 (e.g., [3, 4] or [5, 6]) for reusing partial A4 sheets. */
  slots?: number[]
  /** When true, combines all items into one compact Combined Receipt placed inside a single chosen slot. */
  combineIntoSingleSlot?: boolean
}

export async function createEcoStampSheetPdfBytes(
  items: OfficialReceiptData[],
  perPage: EcoSheetLayout = 4,
  options?: EcoStampSheetOptions,
): Promise<Uint8Array> {
  if (items.length === 0) {
    throw new Error('At least one order is required to generate an eco stamp sheet.')
  }

  const pdfDoc = await PDFDocument.create()
  const courier = await pdfDoc.embedFont(StandardFonts.Courier)
  const courierBold = await pdfDoc.embedFont(StandardFonts.CourierBold)

  // Embed shared brand logo & PAID seal watermark once for lightweight multi-stamp PDFs
  const first = items[0]
  const [logoBytes, sealBytes] = await Promise.all([
    resolveLogoBytes(first.logo_bytes),
    resolveSealBytes(first.seal_bytes),
  ])
  const [logoImage, sealImage] = await Promise.all([
    embedLogoImage(pdfDoc, logoBytes),
    embedLogoImage(pdfDoc, sealBytes),
  ])

  // A4 Portrait (210mm x 297mm)
  const pageWidth = 595.28
  const pageHeight = 841.89
  const cols = 2
  const rows = perPage === 6 ? 3 : 2
  const marginX = perPage === 6 ? 12 : 14
  const marginY = perPage === 6 ? 12 : 14
  const gridWidth = pageWidth - marginX * 2
  const gridHeight = pageHeight - marginY * 2
  const cellW = gridWidth / cols
  const cellH = gridHeight / rows

  // Ink-saver palette: ~84% dark gray for text & light gray for guides, pure black ONLY for QR
  const white = rgb(1, 1, 1)
  const inkPrimary = rgb(0.16, 0.16, 0.16)
  const inkMuted = rgb(0.32, 0.32, 0.32)
  const inkLine = rgb(0.48, 0.48, 0.48)
  const cutGuideColor = rgb(0.66, 0.66, 0.66)

  // Sanitize optional 1-indexed slot positions for page 1 (convert to 0-indexed)
  const validPage1Slots = Array.from(
    new Set(
      (options?.slots ?? [])
        .map((n) => Math.floor(Number(n)))
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= perPage)
        .map((n) => n - 1),
    ),
  )

  // Special mode: pack ALL selected orders into ONE compact Combined Receipt inside a single chosen slot
  if (options?.combineIntoSingleSlot && items.length > 1) {
    const targetSlotIndex = validPage1Slots[0] ?? 0
    const col = targetSlotIndex % cols
    const rowFromTop = Math.floor(targetSlotIndex / cols)
    const cellLeft = marginX + col * cellW
    const cellTop = pageHeight - marginY - rowFromTop * cellH
    const cellBottom = cellTop - cellH

    const page = pdfDoc.addPage([pageWidth, pageHeight])
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
      color: white,
    })

    // Faint dashed cut guide ONLY around the 1 occupied slot
    page.drawRectangle({
      x: cellLeft,
      y: cellBottom,
      width: cellW,
      height: cellH,
      borderColor: cutGuideColor,
      borderWidth: 0.45,
      borderDashArray: [4, 4],
    })

    const pad = perPage === 6 ? 10 : 12
    const innerLeft = cellLeft + pad
    const innerRight = cellLeft + cellW - pad
    const innerTop = cellTop - pad
    const innerBottom = cellBottom + pad
    const innerW = innerRight - innerLeft
    const isCompact = perPage === 6

    const breakdowns = items.map(computeOrderBreakdown)
    const distinctNames = Array.from(
      new Set(breakdowns.map((b) => b.customerName).filter((n) => n && n !== 'Walk-in / Guest')),
    )
    const customerNameDisplay =
      distinctNames.length === 0
        ? breakdowns[0].customerName
        : distinctNames.length === 1
          ? distinctNames[0]
          : `${distinctNames[0]} (+${distinctNames.length - 1})`

    const distinctPhones = Array.from(
      new Set(breakdowns.map((b) => b.customerPhone).filter((p) => p && p !== 'N/A')),
    )
    const customerPhoneDisplay =
      distinctPhones.length === 0
        ? breakdowns[0].customerPhone
        : distinctPhones.length === 1
          ? distinctPhones[0]
          : `${distinctPhones[0]} (+${distinctPhones.length - 1})`

    const distinctPlaces = Array.from(
      new Set(breakdowns.map((b) => b.deliveryPlaceDisplay).filter(Boolean)),
    )
    const deliveryPlaceSummary =
      distinctPlaces.length === 0 ? 'Standard / Counter' : distinctPlaces.join(', ')

    const distinctDates = Array.from(new Set(breakdowns.map((b) => b.formattedOrderDate)))
    const orderDateSummary =
      distinctDates.length === 1
        ? distinctDates[0]
        : `${distinctDates[0]} - ${distinctDates[distinctDates.length - 1]}`

    const sumOrderAmountPoisha = breakdowns.reduce((s, b) => s + b.effectiveOrderAmountPoisha, 0)
    const sumDiscountPoisha = breakdowns.reduce((s, b) => s + b.discountPoisha, 0)
    const sumAdminDiscountPoisha = breakdowns.reduce((s, b) => s + b.adminDiscountPoisha, 0)
    const firstAdminLabel =
      breakdowns.find((b) => b.adminDiscountPoisha > 0 && b.adminDiscountLabel)?.adminDiscountLabel ||
      'Cashback/Off'
    const sumDeliveryPoisha = breakdowns.reduce((s, b) => s + b.effectiveDeliveryPoisha, 0)
    const sumTotalPoisha = breakdowns.reduce((s, b) => s + b.totalPoisha, 0)

    const sumOrderAmountTk = (sumOrderAmountPoisha / 100).toFixed(2)
    const sumDiscountTk = (sumDiscountPoisha / 100).toFixed(2)
    const sumAdminDiscountTk = (sumAdminDiscountPoisha / 100).toFixed(2)
    const sumDeliveryTk = (sumDeliveryPoisha / 100).toFixed(2)
    const sumTotalTk = (sumTotalPoisha / 100).toFixed(2)

    // 0. Eco Watermark Seal (0.14 opacity)
    const sealSize = isCompact ? 102 : 136
    const sealX = cellLeft + (cellW - sealSize) / 2
    const sealY = isCompact ? innerBottom + 24 : innerBottom + 34
    if (sealImage) {
      page.drawImage(sealImage, {
        x: sealX,
        y: sealY,
        width: sealSize,
        height: sealSize,
        opacity: 0.14,
      })
    }

    // 1. Top-Left Brand + Combined Badge
    const logoSize = isCompact ? 20 : 25
    const logoX = innerLeft
    const logoY = innerTop - logoSize - 1
    if (logoImage) {
      page.drawImage(logoImage, {
        x: logoX,
        y: logoY,
        width: logoSize,
        height: logoSize,
        opacity: 0.78,
      })
    }

    const brandX = logoImage ? logoX + logoSize + 6 : innerLeft
    page.drawText('PrintKloud', {
      x: brandX,
      y: innerTop - (isCompact ? 11 : 13),
      size: isCompact ? 10.5 : 12.2,
      font: courierBold,
      color: inkPrimary,
    })
    page.drawText('printkloud.me', {
      x: brandX,
      y: innerTop - (isCompact ? 20 : 23),
      size: isCompact ? 6.2 : 6.8,
      font: courier,
      color: inkMuted,
    })

    const combinedTitle = `COMBINED (${items.length} ORDERS)`
    page.drawText(combinedTitle, {
      x: innerLeft,
      y: innerTop - (isCompact ? 34 : 40),
      size: isCompact ? 8.0 : 9.0,
      font: courierBold,
      color: inkPrimary,
    })
    page.drawText(
      fitTextToWidth(orderDateSummary, courier, isCompact ? 6.0 : 6.6, innerW - (isCompact ? 54 : 62)),
      {
        x: innerLeft,
        y: innerTop - (isCompact ? 43 : 50),
        size: isCompact ? 6.0 : 6.6,
        font: courier,
        color: inkMuted,
      },
    )

    // 2. Top-Right QR Code (Pure black)
    const qrSize = isCompact ? 40 : 48
    const qrPad = 2
    const qrX = innerRight - qrSize - qrPad
    const qrY = innerTop - qrSize - qrPad
    const allTokens = breakdowns.map((b) => b.tokenDisplay)
    const qrTokensSummary =
      allTokens.length <= 6
        ? allTokens.join(',')
        : `${allTokens.slice(0, 6).join(',')},+${allTokens.length - 6}`
    const qrPayload = `https://printkloud.me/?tokens=${encodeURIComponent(qrTokensSummary)}&count=${items.length}&amount=${encodeURIComponent(sumTotalTk)}&verified=true`
    const qrPngBytes = await generateQrPngBuffer(qrPayload)
    const qrImage = await pdfDoc.embedPng(qrPngBytes)

    page.drawRectangle({
      x: qrX - qrPad,
      y: qrY - qrPad,
      width: qrSize + qrPad * 2,
      height: qrSize + qrPad * 2,
      borderColor: inkLine,
      borderWidth: 0.55,
      borderDashArray: [2.5, 2.5],
    })
    page.drawImage(qrImage, {
      x: qrX,
      y: qrY,
      width: qrSize,
      height: qrSize,
    })

    // 3. Combined Info + Itemized Orders + Payment Summary
    let cellCursorY = innerTop - (isCompact ? 50 : 59)
    const drawCellHLine = (yPos: number, thickness = 0.55) => {
      page.drawLine({
        start: { x: innerLeft, y: yPos },
        end: { x: innerRight, y: yPos },
        thickness,
        color: inkLine,
        dashArray: [2.5, 2.5],
      })
    }

    drawCellHLine(cellCursorY, 0.7)

    const summaryRows: [string, string][] = [
      ['Subtotal', `BDT ${sumOrderAmountTk}`],
    ]
    if (sumDiscountPoisha > 0) {
      summaryRows.push(['Promo/% Off', `-BDT ${sumDiscountTk}`])
    }
    if (sumAdminDiscountPoisha > 0) {
      summaryRows.push([firstAdminLabel, `-BDT ${sumAdminDiscountTk}`])
    }
    if (sumDeliveryPoisha > 0 || !isCompact) {
      summaryRows.push(['Delivery Fee', `BDT ${sumDeliveryTk}`])
    }

    const headerRows: [string, string][] = isCompact
      ? [
          ['Customer', `${customerNameDisplay} (${customerPhoneDisplay})`],
          ['Delivery', deliveryPlaceSummary],
        ]
      : [
          ['Customer', customerNameDisplay],
          ['Phone', customerPhoneDisplay],
          ['Delivery', deliveryPlaceSummary],
        ]

    const footerReserve = isCompact ? 13 : 16
    const totalBarHeight = isCompact ? 19 : 22
    const availableHeight = cellCursorY - (innerBottom + footerReserve + totalBarHeight + 4)

    // Determine how many order lines fit cleanly without ever overflowing the slot
    const maxVisibleOrders = isCompact ? 5 : 9
    const visibleBreakdowns =
      breakdowns.length <= maxVisibleOrders
        ? breakdowns
        : breakdowns.slice(0, maxVisibleOrders - 1)
    const hiddenOrderCount = breakdowns.length - visibleBreakdowns.length

    const orderLineCount = visibleBreakdowns.length + (hiddenOrderCount > 0 ? 1 : 0)
    const totalRowCount = headerRows.length + orderLineCount + summaryRows.length
    const baseRowH = isCompact ? 13.8 : 17.5
    const rowH = Math.min(baseRowH, Math.max(10.2, availableHeight / Math.max(1, totalRowCount)))
    const fontSize = isCompact ? (rowH < 12 ? 6.2 : 6.7) : rowH < 14 ? 7.0 : 7.6
    const labelColW = isCompact ? 62 : 76
    const valMaxW = innerW - labelColW - 6

    const drawKvRow = (label: string, value: string, dividerThickness = 0.35) => {
      const textY = cellCursorY - rowH * 0.72
      const fittedLabel = fitTextToWidth(label, courier, fontSize, labelColW - 4)
      const fittedVal = fitTextToWidth(value, courier, fontSize, valMaxW)
      const valW = courier.widthOfTextAtSize(fittedVal, fontSize)
      page.drawText(fittedLabel, {
        x: innerLeft + 2,
        y: textY,
        size: fontSize,
        font: courier,
        color: inkMuted,
      })
      page.drawText(fittedVal, {
        x: innerRight - 2 - valW,
        y: textY,
        size: fontSize,
        font: courier,
        color: inkPrimary,
      })
      cellCursorY -= rowH
      if (dividerThickness > 0) drawCellHLine(cellCursorY, dividerThickness)
    }

    for (let i = 0; i < headerRows.length; i++) {
      drawKvRow(
        headerRows[i][0],
        headerRows[i][1],
        i === headerRows.length - 1 ? 0.65 : 0.35,
      )
    }

    // Compact 1-line itemized orders
    for (let i = 0; i < visibleBreakdowns.length; i++) {
      const b = visibleBreakdowns[i]
      const textY = cellCursorY - rowH * 0.72
      const amtText = `BDT ${b.totalTk}`
      const amtW = courierBold.widthOfTextAtSize(amtText, fontSize)
      const shortSpec = `${b.paperAndSideDisplay.replace('Single', 'Sgl').replace('Duplex', 'Dup')} ${b.pagesAndCopiesDisplay}`
      const leftText = fitTextToWidth(
        `${i + 1}. ${b.tokenDisplay} (${shortSpec})`,
        courier,
        fontSize,
        innerW - amtW - 10,
      )
      page.drawText(leftText, {
        x: innerLeft + 2,
        y: textY,
        size: fontSize,
        font: courier,
        color: inkPrimary,
      })
      page.drawText(amtText, {
        x: innerRight - 2 - amtW,
        y: textY,
        size: fontSize,
        font: courierBold,
        color: inkPrimary,
      })
      cellCursorY -= rowH
      const isLastItem = i === visibleBreakdowns.length - 1 && hiddenOrderCount === 0
      drawCellHLine(cellCursorY, isLastItem ? 0.65 : 0.25)
    }

    if (hiddenOrderCount > 0) {
      const textY = cellCursorY - rowH * 0.72
      const hiddenSumPoisha = breakdowns
        .slice(visibleBreakdowns.length)
        .reduce((s, b) => s + b.totalPoisha, 0)
      const hiddenAmt = `BDT ${(hiddenSumPoisha / 100).toFixed(2)}`
      const hiddenAmtW = courierBold.widthOfTextAtSize(hiddenAmt, fontSize)
      page.drawText(`+ ${hiddenOrderCount} more orders`, {
        x: innerLeft + 2,
        y: textY,
        size: fontSize,
        font: courierBold,
        color: inkMuted,
      })
      page.drawText(hiddenAmt, {
        x: innerRight - 2 - hiddenAmtW,
        y: textY,
        size: fontSize,
        font: courierBold,
        color: inkPrimary,
      })
      cellCursorY -= rowH
      drawCellHLine(cellCursorY, 0.65)
    }

    for (let i = 0; i < summaryRows.length; i++) {
      drawKvRow(
        summaryRows[i][0],
        summaryRows[i][1],
        i === summaryRows.length - 1 ? 0 : 0.35,
      )
    }

    // 4. Bold Total Bar
    drawCellHLine(cellCursorY, 0.75)
    const totalSize = isCompact ? 8.0 : 8.8
    const totalLabel = 'Payment Received'
    const totalValue = `BDT ${sumTotalTk}`
    const totalValW = courierBold.widthOfTextAtSize(totalValue, totalSize)
    const totalTextY = cellCursorY - totalBarHeight * 0.68

    page.drawText(totalLabel, {
      x: innerLeft + 2,
      y: totalTextY,
      size: totalSize,
      font: courierBold,
      color: inkPrimary,
    })
    page.drawText(totalValue, {
      x: innerRight - 2 - totalValW,
      y: totalTextY,
      size: totalSize,
      font: courierBold,
      color: inkPrimary,
    })

    cellCursorY -= totalBarHeight
    drawCellHLine(cellCursorY, 0.75)

    // 5. Minimal Footer
    const miniFooter = 'printkloud.me · Contact: 01518962340'
    const miniFooterSize = isCompact ? 6.0 : 6.6
    const miniFooterW = courier.widthOfTextAtSize(miniFooter, miniFooterSize)
    page.drawText(miniFooter, {
      x: cellLeft + (cellW - miniFooterW) / 2,
      y: innerBottom + 2,
      size: miniFooterSize,
      font: courier,
      color: inkMuted,
    })

    return pdfDoc.save()
  }

  // Build page assignments: each entry is an array of { item, slotIndex (0..perPage-1) }
  const pagesPlan: Array<Array<{ item: OfficialReceiptData; slotIndex: number }>> = []
  let cursor = 0

  if (validPage1Slots.length > 0) {
    const firstPageEntries: Array<{ item: OfficialReceiptData; slotIndex: number }> = []
    for (const slotIndex of validPage1Slots) {
      if (cursor >= items.length) break
      firstPageEntries.push({ item: items[cursor], slotIndex })
      cursor++
    }
    if (firstPageEntries.length > 0) {
      pagesPlan.push(firstPageEntries)
    }
  }

  while (cursor < items.length) {
    const chunk = items.slice(cursor, cursor + perPage)
    pagesPlan.push(chunk.map((item, idx) => ({ item, slotIndex: idx })))
    cursor += chunk.length
  }

  for (const pageEntries of pagesPlan) {
    const page = pdfDoc.addPage([pageWidth, pageHeight])

    // Clean white A4 canvas
    page.drawRectangle({
      x: 0,
      y: 0,
      width: pageWidth,
      height: pageHeight,
      color: white,
    })

    for (const { item, slotIndex } of pageEntries) {
      const info = computeOrderBreakdown(item)
      const col = slotIndex % cols
      const rowFromTop = Math.floor(slotIndex / cols)

      const cellLeft = marginX + col * cellW
      const cellTop = pageHeight - marginY - rowFromTop * cellH
      const cellBottom = cellTop - cellH

      // Draw faint dashed scissor cut border ONLY around occupied slots
      // so unused slots on the A4 sheet stay 100% blank and reusable!
      page.drawRectangle({
        x: cellLeft,
        y: cellBottom,
        width: cellW,
        height: cellH,
        borderColor: cutGuideColor,
        borderWidth: 0.45,
        borderDashArray: [4, 4],
      })

      const pad = perPage === 6 ? 10 : 12
      const innerLeft = cellLeft + pad
      const innerRight = cellLeft + cellW - pad
      const innerTop = cellTop - pad
      const innerBottom = cellBottom + pad
      const innerW = innerRight - innerLeft
      const labelColW = perPage === 6 ? 72 : 84
      const valMaxW = innerW - labelColW - 8

      const isCompact = perPage === 6

      // 0. Eco Watermark Seal (0.14 opacity — ~50% ink savings, tucked behind lower/payment section)
      const sealSize = isCompact ? 102 : 136
      const sealX = cellLeft + (cellW - sealSize) / 2
      const sealY = isCompact ? innerBottom + 24 : innerBottom + 34

      if (sealImage) {
        page.drawImage(sealImage, {
          x: sealX,
          y: sealY,
          width: sealSize,
          height: sealSize,
          opacity: 0.14,
        })
      } else {
        const cx = cellLeft + cellW / 2
        const cy = sealY + sealSize / 2
        page.drawCircle({
          x: cx,
          y: cy,
          size: sealSize * 0.36,
          borderColor: inkPrimary,
          borderWidth: 1.2,
          borderOpacity: 0.14,
        })
        page.drawText('PAID', {
          x: cx - 16,
          y: cy - 6,
          size: 13,
          font: courierBold,
          color: inkPrimary,
          opacity: 0.14,
          rotate: degrees(12),
        })
      }

      // 1. Top-Left Compact Brand + Logo (78% opacity to conserve ink)
      const logoSize = isCompact ? 20 : 25
      const logoX = innerLeft
      const logoY = innerTop - logoSize - 1

      if (logoImage) {
        page.drawImage(logoImage, {
          x: logoX,
          y: logoY,
          width: logoSize,
          height: logoSize,
          opacity: 0.78,
        })
      }

      const brandX = logoImage ? logoX + logoSize + 6 : innerLeft
      page.drawText('PrintKloud', {
        x: brandX,
        y: innerTop - (isCompact ? 11 : 13),
        size: isCompact ? 10.5 : 12.2,
        font: courierBold,
        color: inkPrimary,
      })
      page.drawText('printkloud.me', {
        x: brandX,
        y: innerTop - (isCompact ? 20 : 23),
        size: isCompact ? 6.2 : 6.8,
        font: courier,
        color: inkMuted,
      })

      // Token badge right below brand on left so operator spots it instantly
      const tokenFontSize = isCompact ? 8.2 : 9.2
      const tokenText = fitTextToWidth(
        info.tokenDisplay,
        courierBold,
        tokenFontSize,
        innerW - (isCompact ? 54 : 62),
      )
      page.drawText(tokenText, {
        x: innerLeft,
        y: innerTop - (isCompact ? 34 : 40),
        size: tokenFontSize,
        font: courierBold,
        color: inkPrimary,
      })
      page.drawText(`${info.formattedOrderDate} · ${info.uploadMethodDisplay}`, {
        x: innerLeft,
        y: innerTop - (isCompact ? 43 : 50),
        size: isCompact ? 6.1 : 6.6,
        font: courier,
        color: inkMuted,
      })

      // 2. Top-Right QR Code (Pure black for 100% instant scanning)
      const qrSize = isCompact ? 40 : 48
      const qrPad = 2
      const qrX = innerRight - qrSize - qrPad
      const qrY = innerTop - qrSize - qrPad

      const qrPayload = `https://printkloud.me/?token=${encodeURIComponent(info.tokenDisplay)}&amount=${encodeURIComponent(info.totalTk)}&verified=true`
      const qrPngBytes = await generateQrPngBuffer(qrPayload)
      const qrImage = await pdfDoc.embedPng(qrPngBytes)

      page.drawRectangle({
        x: qrX - qrPad,
        y: qrY - qrPad,
        width: qrSize + qrPad * 2,
        height: qrSize + qrPad * 2,
        borderColor: inkLine,
        borderWidth: 0.55,
        borderDashArray: [2.5, 2.5],
      })
      page.drawImage(qrImage, {
        x: qrX,
        y: qrY,
        width: qrSize,
        height: qrSize,
      })

      // 3. Compact Data Rows
      let cursorY = innerTop - (isCompact ? 50 : 59)

      const drawCellHLine = (yPos: number, thickness = 0.55) => {
        page.drawLine({
          start: { x: innerLeft, y: yPos },
          end: { x: innerRight, y: yPos },
          thickness,
          color: inkLine,
          dashArray: [2.5, 2.5],
        })
      }

      drawCellHLine(cursorY, 0.7)

      const detailRows: [string, string][] = isCompact
        ? [
            ['Customer', info.customerName],
            ['Phone', info.customerPhone],
            ['Specs', `${info.paperAndSideDisplay} | ${info.pagesAndCopiesDisplay}`],
            ['Delivery', info.deliveryPlaceDisplay],
          ]
        : [
            ['Customer', info.customerName],
            ['Phone', info.customerPhone],
            ['Paper & Side', info.paperAndSideDisplay],
            ['Pages/Copies', info.pagesAndCopiesDisplay],
            ['Delivery', info.deliveryPlaceDisplay],
          ]

      if (info.printingNotesDisplay) {
        detailRows.push(['Notes', info.printingNotesDisplay])
      }

      // Payment rows
      detailRows.push(['Order Amount', `BDT ${info.orderAmountTk}`])
      if (info.discountPoisha > 0) {
        const label = info.promoCode
          ? `Promo ${info.promoCode}`
          : info.discountPercent > 0
            ? `Off (-${info.discountPercent}%)`
            : 'Discount'
        detailRows.push([label, `-BDT ${info.discountTk}`])
      }
      if (info.adminDiscountPoisha > 0) {
        detailRows.push([
          info.adminDiscountLabel || 'Cashback/Off',
          `-BDT ${info.adminDiscountTk}`,
        ])
      }
      if (info.effectiveDeliveryPoisha > 0 || !isCompact) {
        detailRows.push(['Delivery Fee', `BDT ${info.deliveryFeeTk}`])
      }

      const footerReserve = isCompact ? 13 : 16
      const totalBarHeight = isCompact ? 19 : 22
      const availableForRows = cursorY - (innerBottom + footerReserve + totalBarHeight + 4)
      const baseRowH = isCompact ? 15.5 : 21
      const rowH = Math.min(baseRowH, Math.max(11.5, availableForRows / detailRows.length))
      const fontSize = isCompact ? (rowH < 13 ? 6.6 : 7.0) : 7.8

      for (let i = 0; i < detailRows.length; i++) {
        const [label, rawValue] = detailRows[i]
        const textY = cursorY - rowH * 0.72
        const fittedLabel = fitTextToWidth(label, courier, fontSize, labelColW - 4)
        const fittedVal = fitTextToWidth(rawValue, courier, fontSize, valMaxW)
        const valW = courier.widthOfTextAtSize(fittedVal, fontSize)

        page.drawText(fittedLabel, {
          x: innerLeft + 2,
          y: textY,
          size: fontSize,
          font: courier,
          color: inkMuted,
        })
        page.drawText(fittedVal, {
          x: innerRight - 2 - valW,
          y: textY,
          size: fontSize,
          font: courier,
          color: inkPrimary,
        })

        cursorY -= rowH
        if (i < detailRows.length - 1) {
          drawCellHLine(cursorY, 0.35)
        }
      }

      // 4. Total Bar (Bold Payment Received)
      drawCellHLine(cursorY, 0.75)
      const totalSize = isCompact ? 8.0 : 8.8
      const totalLabel = 'Payment Received'
      const totalValue = `BDT ${info.totalTk}`
      const totalValW = courierBold.widthOfTextAtSize(totalValue, totalSize)
      const totalTextY = cursorY - totalBarHeight * 0.68

      page.drawText(totalLabel, {
        x: innerLeft + 2,
        y: totalTextY,
        size: totalSize,
        font: courierBold,
        color: inkPrimary,
      })
      page.drawText(totalValue, {
        x: innerRight - 2 - totalValW,
        y: totalTextY,
        size: totalSize,
        font: courierBold,
        color: inkPrimary,
      })

      cursorY -= totalBarHeight
      drawCellHLine(cursorY, 0.75)

      // 5. Minimal Ink-Saver Footer
      const miniFooter = 'printkloud.me · Contact: 01518962340'
      const miniFooterSize = isCompact ? 6.0 : 6.6
      const miniFooterW = courier.widthOfTextAtSize(miniFooter, miniFooterSize)
      page.drawText(miniFooter, {
        x: cellLeft + (cellW - miniFooterW) / 2,
        y: innerBottom + 2,
        size: miniFooterSize,
        font: courier,
        color: inkMuted,
      })
    }
  }

  return pdfDoc.save()
}

export async function generateManualJobReceiptPdf(data: OfficialReceiptData): Promise<Blob> {
  const bytes = await createOfficialReceiptPdfBytes(data)
  return new Blob([bytes as BlobPart], { type: 'application/pdf' })
}
