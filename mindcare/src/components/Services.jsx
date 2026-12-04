import React, { useState, useEffect, useMemo, useRef } from 'react'
import { Link } from 'react-router-dom'

const Services = () => {
  const [selectedService, setSelectedService] = useState(null)
  const dialogRef = useRef(null)
  const closeButtonRef = useRef(null)

  const services = useMemo(() => [
    {
      id: "individual",
      title: "Individual Therapy",
      image: `${import.meta.env.BASE_URL}individual.webp`,
      shortDescription: "One-on-one therapy sessions focused on helping individuals explore personal challenges, develop coping strategies, and achieve meaningful personal growth in a supportive, confidential environment.",
      overview: "Individual therapy provides a confidential, one-on-one space to explore personal challenges, gain insight, and develop tools for emotional well-being. Sessions are tailored to your unique goals, experiences, and pace.",
      focusAreas: [
        "Anxiety and stress",
        "Depression and low mood",
        "Self-esteem and confidence",
        "Life transitions and decision-making",
        "Relationship challenges",
        "Personal growth and self-awareness"
      ],
      approach: "We use evidence-based, client-centered techniques that focus on understanding your experiences while building practical coping strategies you can use in everyday life.",
      duration: "50-minute sessions",
      format: "In-person or virtual options available",
      pricing: "Starting at $120 per session",
      audience: "Adults seeking individualized support, personal insight, and long-term emotional well-being.",
      number: "01"
    },
    {
      id: "couples",
      title: "Couples Therapy",
      image: `${import.meta.env.BASE_URL}couples.webp`,
      shortDescription: "Therapy designed to help couples improve communication, resolve conflict, and strengthen emotional connection.",
      overview: "Couples therapy is designed to help partners strengthen communication, rebuild trust, and better understand each other's needs in a supportive and neutral environment.",
      focusAreas: [
        "Communication breakdowns",
        "Conflict resolution",
        "Trust and intimacy concerns",
        "Life transitions or stressors",
        "Premarital or relationship check-ins"
      ],
      approach: "Sessions focus on helping both partners feel heard while developing healthier patterns of communication and connection.",
      duration: "60-minute sessions",
      format: "In-person or virtual options available",
      pricing: "Starting at $150 per session",
      audience: "Couples at any stage of their relationship who want to improve connection, understanding, or navigate challenges together.",
      number: "02"
    },
    {
      id: "family",
      title: "Family Therapy",
      image: `${import.meta.env.BASE_URL}family.webp`,
      shortDescription: "Collaborative therapy focused on improving family dynamics, communication, and mutual understanding.",
      overview: "Family therapy supports families in improving communication, resolving conflict, and strengthening relationships by addressing patterns that affect the entire family system.",
      focusAreas: [
        "Parent-child conflict",
        "Blended family transitions",
        "Behavioral concerns",
        "Major life changes",
        "Improving communication and understanding"
      ],
      approach: "We take a collaborative, family-centered approach that honors each member's perspective while working toward shared goals.",
      duration: "60–75 minute sessions",
      format: "In-person or virtual options available",
      pricing: "Starting at $170 per session",
      audience: "Families seeking support during challenging periods or wanting to build healthier relationships.",
      number: "03"
    },
    {
      id: "anxiety",
      title: "Anxiety & Stress Management",
      image: `${import.meta.env.BASE_URL}anxiety.webp`,
      shortDescription: "Targeted therapy to help clients manage anxiety, stress, and overwhelm using practical tools and evidence-based approaches.",
      overview: "This service focuses on helping individuals understand and manage anxiety, stress, and overwhelm using practical, evidence-based tools.",
      focusAreas: [
        "Chronic stress or burnout",
        "Generalized anxiety",
        "Panic symptoms",
        "Work-life balance challenges",
        "Overwhelm and racing thoughts"
      ],
      approach: "We focus on identifying triggers, developing coping strategies, and building skills to manage stress more effectively in daily life.",
      duration: "50-minute sessions",
      format: "In-person or virtual options available",
      pricing: "Included in individual therapy pricing",
      audience: "Individuals experiencing anxiety or stress who want practical tools and emotional support.",
      number: "04"
    },
    {
      id: "trauma",
      title: "Trauma-Informed Therapy",
      image: `${import.meta.env.BASE_URL}trauma.webp`,
      shortDescription: "Specialized therapy designed to help individuals safely process and heal from past trauma.",
      overview: "Trauma-informed therapy provides a safe, supportive space to process and heal from past trauma at a pace that feels right for you.",
      focusAreas: [
        "Past traumatic experiences",
        "Emotional regulation",
        "Building a sense of safety",
        "Reducing trauma-related symptoms",
        "Restoring trust and self-empowerment"
      ],
      approach: "We prioritize safety, choice, and collaboration, using trauma-informed, evidence-based practices that respect your boundaries and readiness.",
      duration: "50–60 minute sessions",
      format: "In-person or virtual options available",
      pricing: "Starting at $140 per session",
      audience: "Individuals seeking compassionate support for trauma recovery and emotional healing.",
      number: "05"
    },
    {
      id: "transitions",
      title: "Life Transitions & Personal Growth",
      image: `${import.meta.env.BASE_URL}transitions.webp`,
      shortDescription: "Therapy to support individuals navigating major life changes, identity exploration, or personal development goals.",
      overview: "This service supports individuals navigating major life changes, identity exploration, or personal development goals.",
      focusAreas: [
        "Career or academic transitions",
        "Relationship changes",
        "Identity exploration",
        "Personal goal setting",
        "Finding direction and clarity"
      ],
      approach: "Sessions are goal-oriented and reflective, helping you gain insight, build confidence, and move forward with intention.",
      duration: "50-minute sessions",
      format: "In-person or virtual options available",
      pricing: "Included in individual therapy pricing",
      audience: "Individuals seeking guidance, clarity, or support during periods of change or growth.",
      number: "06"
    }
  ], [])

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash
      if (hash.startsWith('#services-')) {
        const serviceId = hash.replace('#services-', '')
        const service = services.find(s => s.id === serviceId)
        if (service) {
          setSelectedService(service)
          // Scroll to services section (only if we're on the home page)
          const servicesElement = document.getElementById('services')
          if (servicesElement) {
            servicesElement.scrollIntoView({ behavior: 'smooth' })
          }
        }
      }
    }

    // Check hash on mount with a small delay to ensure DOM is ready
    const timer = setTimeout(() => {
      handleHashChange()
    }, 100)

    // Listen for hash changes
    window.addEventListener('hashchange', handleHashChange)
    
    // Also listen for popstate (back/forward navigation)
    window.addEventListener('popstate', handleHashChange)

    return () => {
      clearTimeout(timer)
      window.removeEventListener('hashchange', handleHashChange)
      window.removeEventListener('popstate', handleHashChange)
    }
  }, [services])

  // Open the details as a modal dialog. The browser then keeps keyboard focus
  // inside it, closes it on Escape and hands focus back to the button that
  // opened it.
  useEffect(() => {
    const dialog = dialogRef.current
    if (selectedService && dialog && !dialog.open) {
      dialog.showModal()
      // Start on the close button. Left to itself, Chrome focuses the
      // scrolling area instead, and its focus ring is hidden at the edge.
      closeButtonRef.current?.focus()
    }
  }, [selectedService])

  // The close button, the links and a click on the backdrop all close the
  // dialog the way Escape does, so focus goes back where it was
  const closeModal = () => {
    dialogRef.current?.close()
  }

  // Runs however the dialog was closed
  const handleDialogClose = () => {
    setSelectedService(null)
    // Clear hash when closing
    if (window.location.hash.startsWith('#services-')) {
      window.history.replaceState(null, '', window.location.pathname)
    }
  }

  return (
    <>
      <section id="services" className="py-20 md:py-28 bg-white scroll-mt-20">
        <div className="container mx-auto px-5 sm:px-6 lg:px-8">
          <div className="max-w-2xl mb-12 md:mb-16">
            <h2 className="font-display text-4xl md:text-5xl text-stone-900 tracking-[-0.02em]">
              Our services
            </h2>
            <p className="mt-4 text-lg text-stone-600 leading-relaxed">
              Comprehensive mental health care designed to support your journey to wellness.
            </p>
          </div>

          <ul className="grid gap-x-8 gap-y-14 sm:grid-cols-2 lg:grid-cols-3">
            {services.map((service) => (
              <li key={service.id} className="service-card group relative">
                <div className="overflow-hidden rounded-xl bg-stone-100 aspect-[3/2]">
                  <img
                    src={service.image}
                    alt=""
                    loading="lazy"
                    width="960"
                    height="640"
                    className="service-card__img h-full w-full object-cover"
                  />
                </div>
                <h3 className="mt-5 font-display text-2xl text-stone-900 tracking-[-0.01em]">
                  {service.title}
                </h3>
                <p className="mt-2 text-stone-600 leading-relaxed">
                  {service.shortDescription}
                </p>
                <p className="mt-3 text-sm text-stone-500">
                  {service.duration} · {service.pricing}
                </p>
                <button
                  type="button"
                  onClick={() => setSelectedService(service)}
                  className="mt-4 inline-flex items-center text-sm font-semibold text-brand after:absolute after:inset-0 after:content-[''] focus-visible:outline-none"
                  aria-label={`Learn more about ${service.title}`}
                >
                  Learn more
                  <svg className="service-card__arrow ml-2 w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                  </svg>
                </button>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Service Detail Modal */}
      {selectedService && (
        <dialog
          ref={dialogRef}
          aria-labelledby="service-dialog-title"
          onClose={handleDialogClose}
          onClick={(e) => {
            // A click on the dimmed backdrop lands on the dialog element itself
            if (e.target === e.currentTarget) closeModal()
          }}
          className="w-[calc(100%-2rem)] max-w-4xl bg-white backdrop:bg-black/50"
        >
          <div className="max-h-[90vh] overflow-y-auto">
            <div className="sticky top-0 bg-white border-b border-gray-200 px-8 py-6 flex justify-between items-start">
              <h2 id="service-dialog-title" className="text-3xl font-light text-gray-900 tracking-tight">
                {selectedService.title}
              </h2>
              <button
                ref={closeButtonRef}
                type="button"
                onClick={closeModal}
                className="-m-2 p-2 text-stone-500 hover:text-stone-900 transition-colors"
                aria-label="Close"
              >
                <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M6 18L18 6M6 6l12 12" />
                </svg>
              </button>
            </div>

            <div className="px-8 py-8 space-y-8">
              {/* Overview */}
              <div>
                <h3 className="text-xl font-light text-gray-900 mb-3 tracking-tight">Overview</h3>
                <p className="text-gray-600 leading-relaxed font-light">
                  {selectedService.overview}
                </p>
              </div>

              {/* Focus Areas */}
              <div>
                <h3 className="text-xl font-light text-gray-900 mb-4 tracking-tight">
                  {selectedService.id === "individual" || selectedService.id === "anxiety" || selectedService.id === "trauma" || selectedService.id === "transitions" 
                    ? "What We Work On" 
                    : selectedService.id === "couples" 
                    ? "Common Focus Areas" 
                    : "Common Focus Areas"}
                </h3>
                <ul className="space-y-2">
                  {selectedService.focusAreas.map((area, index) => (
                    <li key={index} className="flex items-start text-gray-600 font-light">
                      <span className="mr-3 mt-1">•</span>
                      <span>{area}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Approach */}
              <div>
                <h3 className="text-xl font-light text-gray-900 mb-3 tracking-tight">Our Approach</h3>
                <p className="text-gray-600 leading-relaxed font-light">
                  {selectedService.approach}
                </p>
              </div>

              {/* Session Details */}
              <div>
                <h3 className="text-xl font-light text-gray-900 mb-4 tracking-tight">Session Length & Format</h3>
                <ul className="space-y-2 text-gray-600 font-light">
                  <li className="flex items-start">
                    <span className="mr-3 mt-1">•</span>
                    <span>{selectedService.duration}</span>
                  </li>
                  <li className="flex items-start">
                    <span className="mr-3 mt-1">•</span>
                    <span>{selectedService.format}</span>
                  </li>
                </ul>
              </div>

              {/* Pricing */}
              <div>
                <h3 className="text-xl font-light text-gray-900 mb-3 tracking-tight">Pricing</h3>
                <p className="text-gray-600 font-light">
                  {selectedService.pricing}
                </p>
              </div>

              {/* Who This Is For */}
              <div>
                <h3 className="text-xl font-light text-gray-900 mb-3 tracking-tight">Who This Is For</h3>
                <p className="text-gray-600 leading-relaxed font-light">
                  {selectedService.audience}
                </p>
              </div>

              {/* Next Steps */}
              <div className="pt-6 border-t border-gray-200 flex flex-col sm:flex-row gap-4">
                <Link to="/book-appointment" onClick={closeModal} className="btn-primary text-center">
                  Book an Appointment
                </Link>
                <Link to="/contact" onClick={closeModal} className="btn-secondary text-center">
                  Contact Us to Learn More
                </Link>
              </div>
            </div>
          </div>
        </dialog>
      )}
    </>
  )
}

export default Services
