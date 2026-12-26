import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Eye, EyeOff, Lock, Mail, User } from 'lucide-react';
import { Logo } from '../components/Logo';
import { useCarbonLens } from '../context/CarbonLensContext';

export const AuthPage: React.FC = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { loginWithBackend, signupWithBackend, enterDemoAccount, notify } = useCarbonLens();

  const isSignup = location.pathname === '/signup';
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (isSignup && name.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.includes('@')) {
      setError('Please enter a valid business email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (isSignup && password !== confirmPassword) {
      setError('Password and Confirm Password do not match.');
      return;
    }

    setSubmitting(true);
    try {
      if (isSignup) {
        await signupWithBackend(name.trim(), email.trim(), password, confirmPassword);
        notify('success', 'Account created', 'Complete your business registration to begin tracking.');
        navigate('/register-business');
      } else {
        const loggedUser = await loginWithBackend(email.trim(), password);
        notify('success', 'Signed in', `Welcome back, ${loggedUser.name || loggedUser.email}.`);
        navigate(loggedUser.role === 'admin' ? '/admin' : '/dashboard');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-12 bg-[#F8FAF7]">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-[#0B2F24] p-10 text-white">
        <Link to="/">
          <Logo variant="light" showTagline size="md" />
        </Link>

        <div>
          <h1 className="font-display text-3xl font-bold leading-tight">
            Trusted carbon reporting built for Indian factory floors.
          </h1>
          <p className="mt-4 text-sm leading-relaxed text-[#DCE8E2]">
            Upload monthly electricity bills, diesel receipts, and GST purchase invoices.
            Get an explainable Carbon Trust Score and ROI-ranked reduction plan in minutes.
          </p>
          <div className="mt-8 space-y-3 text-sm text-[#A7F3D0]">
            {[
              'Secure bcrypt-hashed accounts & strict per-business isolation',
              'CEA v22.0 & IPCC / DEFRA verified emission factors',
              'Automatic duplicate invoice & gap detection',
              'Interactive CarbonTwin what-if simulator',
            ].map((item) => (
              <div key={item} className="flex items-center gap-2.5">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#00A676]" />
                <span>{item}</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#124234] p-4 text-xs text-[#DCE8E2]">
          <div className="font-semibold text-[#F3D778] mb-1">Account Isolation</div>
          Every new owner account starts empty and can access only its own business records.
        </div>
      </div>

      {/* Right Auth Form */}
      <div className="flex lg:col-span-7 flex-col items-center justify-center px-5 py-12 sm:px-10">
        <div className="w-full max-w-md">
          <div className="mb-8 lg:hidden">
            <Link to="/">
              <Logo variant="dark" showTagline size="md" />
            </Link>
          </div>

          <div className="cl-card p-7 sm:p-8">
            <div className="mb-6">
              <h2 className="font-display text-2xl font-bold text-[#0B2F24]">
                {isSignup ? 'Create your MSME account' : 'Sign in to CarbonLens'}
              </h2>
              <p className="mt-1 text-sm text-[#475569]">
                {isSignup
                  ? 'Your workspace starts empty — add your real business data in the next step.'
                  : 'Access your carbon dashboard, documents & supplier passport.'}
              </p>
            </div>

            {error && (
              <div className="mb-4 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-3.5 py-2.5 text-xs font-medium text-[#991B1B]">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              {isSignup && (
                <div>
                  <label className="cl-label">Owner / Manager Full Name</label>
                  <div className="relative">
                    <User className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Enter your full name"
                      className="cl-input pl-10"
                      required
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="cl-label">Business Email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@company.in"
                    className="cl-input pl-10"
                    autoComplete="email"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="cl-label">Password {isSignup && <span className="text-[11px] font-normal text-[#64748B]">(min. 8 characters)</span>}</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
                  <input
                    type={showPwd ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="cl-input pl-10 pr-10"
                    autoComplete={isSignup ? 'new-password' : 'current-password'}
                    minLength={isSignup ? 8 : 1}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd((s) => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#1F2937]"
                    aria-label="Toggle password visibility"
                  >
                    {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              {isSignup && (
                <div>
                  <label className="cl-label">Confirm Password</label>
                  <div className="relative">
                    <Lock className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#94A3B8]" />
                    <input
                      type={showConfirmPwd ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-enter password"
                      className="cl-input pl-10 pr-10"
                      autoComplete="new-password"
                      minLength={8}
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPwd((s) => !s)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#94A3B8] hover:text-[#1F2937]"
                      aria-label="Toggle confirm password visibility"
                    >
                      {showConfirmPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>
              )}

              <button type="submit" disabled={submitting} className="cl-btn-primary w-full py-3 mt-2">
                {submitting ? 'Please wait...' : isSignup ? 'Create Account & Register Business' : 'Sign In'}
                <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            {!isSignup && (
              <button
                type="button"
                onClick={() => {
                  enterDemoAccount();
                  notify('info', 'Demo mode enabled', 'Loaded separate illustrative MSME demo workspace.');
                  navigate('/dashboard');
                }}
                className="mt-3 cl-btn-secondary w-full text-xs"
              >
                Explore Separate Illustrative Demo Account
              </button>
            )}

            <div className="mt-6 border-t border-[#E2E8E4] pt-5 text-center text-sm text-[#475569]">
              {isSignup ? (
                <>
                  Already have an account?{' '}
                  <Link to="/login" className="font-semibold text-[#155E3B] hover:underline">
                    Sign in
                  </Link>
                </>
              ) : (
                <>
                  New MSME supplier?{' '}
                  <Link to="/signup" className="font-semibold text-[#155E3B] hover:underline">
                    Create account
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="mt-4 text-center">
            <Link to="/" className="text-xs font-medium text-[#475569] hover:text-[#0B2F24]">
              ← Back to CarbonLens landing page
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
