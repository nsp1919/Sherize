const HEADER_ALIASES = {
  name: ['name', 'full_name', 'customer_name', 'client_name'],
  phone: ['phone', 'mobile', 'contact', 'phone_number', 'mobile_number'],
  email: ['email', 'email_address', 'mail'],
  notes: ['notes', 'note', 'remarks', 'comment', 'comments'],
}

function rowsFromCsv(text) {
  const rows = []
  let row = []
  let field = ''
  let quoted = false

  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]
    if (character === '"') {
      if (quoted && text[index + 1] === '"') {
        field += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === ',' && !quoted) {
      row.push(field)
      field = ''
    } else if ((character === '\n' || character === '\r') && !quoted) {
      if (character === '\r' && text[index + 1] === '\n') index += 1
      row.push(field)
      if (row.some((value) => value.trim())) rows.push(row)
      row = []
      field = ''
    } else {
      field += character
    }
  }

  if (quoted) throw new Error('CSV contains an unclosed quoted field.')
  row.push(field)
  if (row.some((value) => value.trim())) rows.push(row)
  return rows
}

function normalizeHeader(value) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
}

export function parseLeadCsv(text) {
  const rows = rowsFromCsv(String(text || '').replace(/^\uFEFF/, ''))
  if (rows.length < 2) throw new Error('CSV must have a header row and at least one data row.')

  const headers = rows[0].map(normalizeHeader)
  const column = Object.fromEntries(Object.entries(HEADER_ALIASES).map(([name, aliases]) => [
    name,
    headers.findIndex((header) => aliases.includes(header)),
  ]))
  if (column.phone < 0) throw new Error('CSV must have a phone column. Accepted names: phone, mobile, contact, phone_number.')

  const leads = []
  const errors = []
  rows.slice(1).forEach((values, index) => {
    const phone = String(values[column.phone] || '').replace(/\D/g, '')
    const email = column.email < 0 ? '' : String(values[column.email] || '').trim()
    if (phone.length < 10 || phone.length > 15) {
      errors.push(`Row ${index + 2}: phone must contain 10-15 digits.`)
      return
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push(`Row ${index + 2}: email is invalid.`)
      return
    }
    leads.push({
      name: column.name < 0 ? 'Unknown' : String(values[column.name] || '').trim() || 'Unknown',
      phone,
      email,
      notes: column.notes < 0 ? '' : String(values[column.notes] || '').trim(),
    })
  })

  return { leads, errors }
}