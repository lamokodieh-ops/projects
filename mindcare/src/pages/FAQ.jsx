import React from 'react'
import FAQ from '../components/FAQ'
import usePageTitle from '../lib/usePageTitle'

const FAQPage = () => {
  usePageTitle('FAQ · MindCare demo')

  return (
    <FAQ />
  )
}

export default FAQPage

