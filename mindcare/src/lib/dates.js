// Today's date as a date input wants it (YYYY-MM-DD), in the visitor's own time
// zone. toISOString() gives the date in UTC instead, which is already tomorrow
// on an American evening and still yesterday on an Asian morning.
export function todayForDateInput(now = new Date()) {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}
