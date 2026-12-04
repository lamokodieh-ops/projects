import { useEffect } from 'react'

// Gives each page its own title, so browser tabs, history and screen readers
// can tell the pages apart
export default function usePageTitle(title) {
  useEffect(() => {
    document.title = title
  }, [title])
}
