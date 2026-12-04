import React from 'react'
import { Link, useLocation } from 'react-router-dom'

const Footer = () => {
  const location = useLocation()

  const handleHomeClick = (e) => {
    if (location.pathname === '/') {
      e.preventDefault()
      window.scrollTo({ top: 0, behavior: 'smooth' })
      window.history.replaceState(null, '', import.meta.env.BASE_URL)
    }
  }

  return (
    <footer className="on-dark bg-brand-dark text-stone-200 py-14">
      <div className="container mx-auto px-5 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8 mb-8">
          {/* Company Info */}
          <div className="col-span-1 md:col-span-2">
            <div className="mb-6">
              <span className="text-2xl font-light text-white tracking-tight">MindCare</span>
            </div>
            <p className="text-stone-300 mb-6 max-w-md font-light leading-relaxed">
              Supporting healing, growth, and well-being.
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <h2 className="text-white font-light text-lg mb-6 tracking-wide">Quick Links</h2>
            <ul className="space-y-3">
              <li><Link to="/" onClick={handleHomeClick} className="text-stone-300 hover:text-white transition-colors font-light">Home</Link></li>
              <li><Link to="/#services" className="text-stone-300 hover:text-white transition-colors font-light">Services</Link></li>
              <li><Link to="/about" className="text-stone-300 hover:text-white transition-colors font-light">About Us</Link></li>
              <li><Link to="/faq" className="text-stone-300 hover:text-white transition-colors font-light">FAQ</Link></li>
              <li><Link to="/contact" className="text-stone-300 hover:text-white transition-colors font-light">Contact</Link></li>
            </ul>
          </div>

          {/* Contact */}
          <div>
            <h2 className="text-white font-light text-lg mb-6 tracking-wide">Contact</h2>
            <ul className="space-y-4">
              <li className="flex items-start">
                <svg className="w-5 h-5 text-stone-300 mr-3 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" />
                </svg>
                <a href="tel:+16175550142" className="text-stone-300 hover:text-white transition-colors">(617) 555-0142</a>
              </li>
              <li className="flex items-start">
                <svg className="w-5 h-5 text-stone-300 mr-3 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
                </svg>
                <a href="mailto:hello@mindcare.example" className="text-stone-300 hover:text-white transition-colors">hello@mindcare.example</a>
              </li>
              <li className="flex items-start">
                <svg className="w-5 h-5 text-stone-300 mr-3 mt-0.5 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M17.657 16.657L13.414 20.9a1.998 1.998 0 01-2.827 0l-4.244-4.243a8 8 0 1111.314 0z" />
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 11a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
                <span className="text-stone-300">Brattle Street<br />Cambridge, MA</span>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-white/15 pt-8">
          <div className="flex flex-col md:flex-row justify-between items-center text-stone-300 text-sm font-light space-y-4 md:space-y-0">
            <p>MindCare is a made-up practice, built as a portfolio project by Leonard Amo-Kodieh.</p>
          </div>
        </div>
      </div>
    </footer>
  )
}

export default Footer
