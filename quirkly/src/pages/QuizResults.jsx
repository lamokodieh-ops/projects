import { Link, Navigate } from 'react-router-dom';
import { BRAND } from '../brand.js';
import { Card } from '../components/ui/Card.jsx';
import { useQuirkly } from '../context/QuirklyContext.jsx';

export function QuizResults() {
  const { profile } = useQuirkly();
  if (!profile?.onboardingCompleted) return <Navigate to="/onboarding" replace />;

  const challenges = profile.derivedChallenges?.length
    ? profile.derivedChallenges
    : ['Keeping momentum when the schedule gets messy.'];
  const strengths = profile.derivedStrengths?.length
    ? profile.derivedStrengths
    : ['You’re willing to look at how you work. That already puts you ahead.'];

  return (
    <main id="main-content" className="page page--narrow">
      <p className="display" style={{ fontSize: '1.2rem' }}>
        {BRAND.name}
      </p>
      <h1>Your profile is ready</h1>
      <p className="muted">
        This is how you said you like to work. It sets your reminders and layout. It describes preferences, not a diagnosis.
      </p>

      <Card className="stack-lg" style={{ marginTop: '1rem' }}>
        <div>
          <h2 style={{ margin: 0 }}>{profile.derivedProfileType || 'The Flexible Finder'}</h2>
          <p className="muted" style={{ marginBottom: 0 }}>{profile.derivedProfileBlurb}</p>
        </div>
        <div className="stack" style={{ gap: '0.35rem' }}>
          <strong>What gets in your way</strong>
          <ul className="muted" style={{ margin: 0 }}>
            {challenges.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <strong>What works for you</strong>
          <ul className="muted" style={{ margin: 0 }}>
            {strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
        <Link to="/dashboard" className="btn btn--primary btn--block" style={{ textAlign: 'center' }}>
          Go to dashboard
        </Link>
      </Card>
    </main>
  );
}
