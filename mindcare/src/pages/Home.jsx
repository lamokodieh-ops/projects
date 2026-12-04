import React from 'react'
import Hero from '../components/Hero'
import Services from '../components/Services'
import usePageTitle from '../lib/usePageTitle'

const Home = () => {
  usePageTitle('MindCare demo: a made-up therapy practice')

  return (
    <>
      <Hero />
      <Services />
    </>
  )
}

export default Home

