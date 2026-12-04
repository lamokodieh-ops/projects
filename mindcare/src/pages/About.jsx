import React from 'react'
import About from '../components/About'
import usePageTitle from '../lib/usePageTitle'

const AboutPage = () => {
  usePageTitle('About · MindCare demo')

  return (
    <About />
  )
}

export default AboutPage

