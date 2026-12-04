import React from 'react'
import Contact from '../components/Contact'
import usePageTitle from '../lib/usePageTitle'

const ContactPage = () => {
  usePageTitle('Contact · MindCare demo')

  return (
    <Contact />
  )
}

export default ContactPage

