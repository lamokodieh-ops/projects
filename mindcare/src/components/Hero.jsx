import React from 'react'
import { Link } from 'react-router-dom'

const steps = [
  {
    title: 'Book a time',
    text: 'Pick a slot online or call the office. You can start in person or by video.',
  },
  {
    title: 'Meet your therapist',
    text: 'The first session is about what brought you here and what you want to change.',
  },
  {
    title: 'Keep going at your pace',
    text: 'Sessions run 50 to 75 minutes, in the office or online.',
  },
]

const Hero = () => {
  return (
    <>
      <section id="home" className="bg-sand">
        <div className="container mx-auto px-5 sm:px-6 lg:px-8 pt-10 pb-14 md:pt-14 md:pb-20 lg:pt-20 lg:pb-24 grid gap-10 lg:grid-cols-[1.05fr_1fr] lg:gap-16 items-center">
          <div className="max-w-xl">
            <h1 className="font-display text-[2.5rem] leading-[1.08] sm:text-5xl lg:text-[3.6rem] text-stone-900 tracking-[-0.02em]">
              Compassionate care for healing, growth, and lasting change
            </h1>
            <p className="mt-6 text-lg leading-relaxed text-stone-600 max-w-[52ch]">
              We provide personalized, evidence-based therapy to help individuals navigate life's challenges, build resilience, and move toward a healthier, more fulfilling future.
            </p>
            <div className="mt-9 flex flex-col sm:flex-row gap-3">
              <Link to="/book-appointment" className="btn-primary text-center">
                Book an appointment
              </Link>
              <a href="#services" className="btn-secondary text-center">
                See our services
              </a>
            </div>
          </div>

          <figure className="hero-photo relative overflow-hidden rounded-2xl bg-stone-200 aspect-[4/3] lg:aspect-[5/4]">
            <img
              src={`${import.meta.env.BASE_URL}hero-image.webp`}
              alt="A therapist listening to a client in a bright, quiet office"
              width="1600"
              height="1067"
              fetchpriority="high"
              className="h-full w-full object-cover object-[32%_50%]"
            />
          </figure>
        </div>
      </section>

      <section aria-labelledby="how-it-works" className="bg-white border-b border-stone-200/70">
        <div className="container mx-auto px-5 sm:px-6 lg:px-8 py-14 md:py-16 grid gap-10 lg:grid-cols-[minmax(0,14rem)_1fr] lg:gap-16">
          <h2 id="how-it-works" className="font-display text-3xl text-stone-900 tracking-[-0.01em]">
            How it works
          </h2>
          <ol className="grid gap-8 md:grid-cols-3 md:gap-10">
            {steps.map((step, i) => (
              <li key={step.title} className="flex gap-4">
                <span className="font-display text-2xl leading-none text-brand tabular-nums pt-0.5" aria-hidden="true">
                  {i + 1}
                </span>
                <div>
                  <h3 className="font-semibold text-stone-900">{step.title}</h3>
                  <p className="mt-1.5 text-stone-600 leading-relaxed">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </>
  )
}

export default Hero
