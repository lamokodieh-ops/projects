import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'

const ScrollToTop = () => {
  const { pathname, hash, key } = useLocation()

  // A new page starts at the top
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])

  // A link to a section, such as the footer's /#services, lands on that
  // section. React Router does not do this by itself. A hash with no matching
  // element, such as #services-couples, is left to Services, which opens that
  // service instead. The key makes a second click on the same link work too.
  useEffect(() => {
    if (!hash) return
    document.getElementById(hash.slice(1))?.scrollIntoView()
  }, [pathname, hash, key])

  return null
}

export default ScrollToTop
