import React, { useState, useEffect, useRef, Suspense } from 'react';
import { useSupabaseAuth } from '../context/SupabaseAuthContext';
import { useUsernameValidation } from '../hooks/useUsernameValidation';
import '../styles/login-screen.css';
import ModalShell from './ModalShell';
import AppSwitch from './AppSwitch';
import { withTimeout, LOGIN_TIMEOUT_MESSAGE } from '../utils/asyncGuards';

// Safety net on top of the per-step timeouts in SupabaseAuthContext (about
// 15 s each): the button can never stay on "Logging in..." forever.
const SUBMIT_TIMEOUT_MS = 60000;

// Lazy load modal components for better code splitting
const RecoveryModal = React.lazy(() => import('./RecoveryModal'));

const LoginScreen = () => {
  const { login, register, loginAsGuest, resetPassword, isLoading, isFailsafeMode, networkStatus } = useSupabaseAuth();
  const loginButtonRef = useRef(null);
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [formData, setFormData] = useState({
    email: '',
    username: '',
    fullName: '',
    password: '',
    confirmPassword: '',
    rememberMe: false
  });
  const [errors, setErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showError, setShowError] = useState(false);
  const [inputFocused, setInputFocused] = useState(false);
  const [errorKey, setErrorKey] = useState(0);
  const [showRecoveryModal, setShowRecoveryModal] = useState(false);
  const [showPasswordReset, setShowPasswordReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [isResetting, setIsResetting] = useState(false);

  // Username validation hook - only used in registration mode
  const usernameValidation = useUsernameValidation(
    !isLoginMode ? formData.username : '',
    500
  );

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;

    // Handle checkboxes differently than text inputs
    const fieldValue = type === 'checkbox' ? checked : value;

    setFormData(prev => ({ ...prev, [name]: fieldValue }));
    setInputFocused(true);
    // Clear error for this field when user starts typing
    if (errors[name]) {
      setErrors(prev => ({ ...prev, [name]: '' }));
    }
  };

  const validateForm = () => {
    const newErrors = {};

    // Email validation only for registration
    if (!isLoginMode) {
      if (!formData.email.trim()) {
        newErrors.email = 'Email is required';
      } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.email)) {
        newErrors.email = 'Please enter a valid email address';
      }
    }

    // Username validation (required for both login and registration)
    if (!formData.username.trim()) {
      newErrors.username = 'Username is required';
    } else if (formData.username.trim().length < 3) {
      newErrors.username = 'Username must be at least 3 characters';
    } else if (formData.username.trim().length > 20) {
      newErrors.username = 'Username must be 20 characters or less';
    } else if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(formData.username.trim())) {
      newErrors.username = 'Username must start with a letter and contain only letters, numbers, and underscores';
    }

    // For registration, check if username is available
    if (!isLoginMode && usernameValidation.isAvailable === false) {
      newErrors.username = usernameValidation.error || 'Username is not available';
    }

    // Full name only required for registration
    if (!isLoginMode) {
      if (!formData.fullName.trim()) {
        newErrors.fullName = 'Full name is required';
      }
    }

    if (!formData.password) {
      newErrors.password = 'Password is required';
    } else if (formData.password.length < 6) {
      newErrors.password = 'Password must be at least 6 characters';
    }

    if (!isLoginMode && formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match';
    }

    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!validateForm()) {
      return;
    }

    setIsSubmitting(true);

    try {
      if (isLoginMode) {
        await withTimeout(
          login(formData.username, formData.password, formData.rememberMe),
          SUBMIT_TIMEOUT_MS,
          LOGIN_TIMEOUT_MESSAGE,
        );
      } else {
        await withTimeout(
          register(formData.username, formData.password, formData.email, formData.fullName),
          SUBMIT_TIMEOUT_MS,
          'Creating the account timed out. Check your connection and try again.',
        );
        // Switch to login mode after successful registration
        setIsLoginMode(true);
        setFormData(prev => ({
          ...prev,
          fullName: '',
          password: '',
          confirmPassword: ''
        }));
      }
    } catch (error) {
      // Force animation on every error by incrementing key
      setErrorKey(prev => prev + 1);
      setErrors({ general: error.message });
      setShowError(true);
    } finally {
      setIsSubmitting(false);
      // Force button blur immediately using ref
      if (loginButtonRef.current) {
        loginButtonRef.current.blur();
      }
      // Also clear any document focus
      if (document.activeElement) {
        document.activeElement.blur();
      }
    }
  };

  const handleGuestLogin = async () => {
    setIsSubmitting(true);
    try {
      await loginAsGuest();
    } catch (error) {
      setErrorKey(prev => prev + 1);
      setErrors({ general: "Failed to enter Test Mode. " + error.message });
      setShowError(true);
      setIsSubmitting(false);
    }
  };

  const handleResetPassword = async () => {
    if (!resetEmail.trim()) {
      setErrors({ reset: 'Username or email is required for password reset' });
      return;
    }

    // Check if input is email
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail);

    if (isEmail) {
      // Validate email format
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(resetEmail)) {
        setErrors({ reset: 'Please enter a valid email address' });
        return;
      }
    } else {
      // Validate username format
      if (resetEmail.length < 3) {
        setErrors({ reset: 'Username must be at least 3 characters' });
        return;
      }
      if (resetEmail.length > 20) {
        setErrors({ reset: 'Username must be 20 characters or less' });
        return;
      }
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(resetEmail)) {
        setErrors({ reset: 'Username must start with a letter and contain only letters, numbers, and underscores' });
        return;
      }
    }

    setIsResetting(true);
    setErrors({});

    try {
      await resetPassword(resetEmail);

      // Clear specific reset errors
      setErrors({});

      // Delay closing modal slightly for better UX
      setTimeout(() => {
        setShowPasswordReset(false);
        setResetEmail('');
        // Show success message in the main form
        setErrors({ general: '✅ Password reset link sent! Check your inbox.' });
        setShowError(true);
      }, 500);
    } catch (error) {
      setErrors({ reset: error.message });
    } finally {
      setIsResetting(false);
    }
  };

  const toggleMode = () => {
    setIsLoginMode(!isLoginMode);
    setErrors({});
    setFormData(prev => ({
      ...prev,
      fullName: '',
      password: '',
      confirmPassword: '',
      // Clear email only when switching to login mode
      email: isLoginMode ? prev.email : ''
    }));
    setShowError(false); // Hide error when switching modes
    setInputFocused(false);
    setErrorKey(0); // Reset error key when switching modes
  };

  if (isLoading) {
    return (
      <div className="login-screen">
        <div className="login-glass-card" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '300px' }}>
          <div className="spinner" style={{ width: '40px', height: '40px', border: '3px solid rgba(0, 240, 255, 0.2)', borderTopColor: '#00f0ff', borderRadius: '50%', animation: 'spin 0.8s linear infinite' }}></div>
          <p style={{ color: 'white', marginTop: '16px', fontWeight: 600 }}>Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="login-screen">
      <div className="login-glass-card">
        {/* Offline/Status Indicator */}
        {(isFailsafeMode || !networkStatus.isOnline) && (
          <div style={{ marginBottom: '24px', padding: '16px', background: 'rgba(245, 158, 11, 0.15)', border: '1px solid rgba(245, 158, 11, 0.3)', borderRadius: '16px', color: '#f59e0b', textAlign: 'center' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px', fontWeight: 600 }}>
              <span style={{ fontSize: '20px' }}>
                {!networkStatus.isOnline ? '📴' : '⚠️'}
              </span>
              <span>
                {!networkStatus.isOnline ? 'Offline Mode' : 'Supabase Unavailable - Using Local Mode'}
              </span>
            </div>
          </div>
        )}

        <div className="login-header-group">
          <div className="login-app-icon">🕐</div>
          <h1 className="login-title">TimeTracker</h1>
          <p className="login-subtitle">
            Professional Time Management
            {isFailsafeMode && (
              <span style={{ background: 'rgba(255, 0, 128, 0.2)', border: '1px solid rgba(255, 0, 128, 0.4)', color: 'white', padding: '2px 8px', borderRadius: '12px', fontSize: '12px', marginLeft: '8px', fontWeight: 'bold' }}>Offline</span>
            )}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          {errors.general && (
            <div className="login-error-message" key={errorKey}>
              <span style={{ fontSize: '20px' }}>⚠️</span>
              <div>
                <strong style={{ display: 'block', marginBottom: '4px', color: '#ff0080' }}>Login Error</strong>
                <p style={{ margin: 0 }}>{errors.general}</p>
              </div>
            </div>
          )}

          {/* Email field - only shown in registration mode */}
          {!isLoginMode && (
            <div className="login-form-group">
              <label htmlFor="email">Email</label>
              <input
                type="email"
                id="email"
                name="email"
                value={formData.email}
                onChange={handleInputChange}
                className={`login-input ${errors.email ? 'error' : ''}`}
                placeholder="Enter your email"
                autoComplete="email"
                required
              />
              {errors.email && <span className="login-field-error">{errors.email}</span>}
            </div>
          )}

          <div className="login-form-group">
            <label htmlFor="username">
              {isLoginMode ? 'Username' : 'Username (Display Name)'}
            </label>
            <input
              type="text"
              id="username"
              name="username"
              value={formData.username}
              onChange={handleInputChange}
              className={`login-input ${errors.username ? 'error' : ''} ${!isLoginMode && usernameValidation.isChecking ? 'checking' : ''}`}
              placeholder={isLoginMode ? "Enter your username" : "Choose a username"}
              autoComplete="username"
              required
            />
            {errors.username && <span className="login-field-error">{errors.username}</span>}
            
            {!isLoginMode && !errors.username && formData.username && (
              <div className="username-status">
                {usernameValidation.isChecking && (
                  <span className="checking-status">Checking availability...</span>
                )}
                {usernameValidation.isAvailable === true && (
                  <span className="available-status">✓ Username is available</span>
                )}
                {usernameValidation.isAvailable === false && (
                  <span className="unavailable-status">✗ {usernameValidation.error || 'Username is not available'}</span>
                )}
              </div>
            )}
          </div>

          {!isLoginMode && (
            <div className="login-form-group">
              <label htmlFor="fullName">Full Name</label>
              <input
                type="text"
                id="fullName"
                name="fullName"
                value={formData.fullName}
                onChange={handleInputChange}
                className={`login-input ${errors.fullName ? 'error' : ''}`}
                placeholder="Enter your full name"
                autoComplete="name"
                required
              />
              {errors.fullName && <span className="login-field-error">{errors.fullName}</span>}
            </div>
          )}

          <div className="login-form-group">
            <label htmlFor="password">Password</label>
            <input
              type="password"
              id="password"
              name="password"
              value={formData.password}
              onChange={handleInputChange}
              className={`login-input ${errors.password ? 'error' : ''}`}
              placeholder="Enter your password"
              autoComplete={isLoginMode ? 'current-password' : 'new-password'}
              required
            />
            {errors.password && <span className="login-field-error">{errors.password}</span>}
          </div>

          {isLoginMode && (
            <div className="login-checkbox-group">
              <AppSwitch
                ariaLabel="Remember me for 30 days"
                checked={formData.rememberMe}
                onCheckedChange={(checked) =>
                  handleInputChange({ target: { name: 'rememberMe', type: 'checkbox', checked } })
                }
              />
              <span>Remember me for 30 days</span>
            </div>
          )}

          {!isLoginMode && (
            <div className="login-form-group">
              <label htmlFor="confirmPassword">Confirm Password</label>
              <input
                type="password"
                id="confirmPassword"
                name="confirmPassword"
                value={formData.confirmPassword}
                onChange={handleInputChange}
                className={`login-input ${errors.confirmPassword ? 'error' : ''}`}
                placeholder="Confirm your password"
                autoComplete="new-password"
                required
              />
              {errors.confirmPassword && <span className="login-field-error">{errors.confirmPassword}</span>}
            </div>
          )}

          <button
            ref={loginButtonRef}
            type="submit"
            className="login-primary-btn"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <>
                <span className="btn-spinner"></span>
                {isLoginMode ? 'Logging in...' : 'Creating account...'}
              </>
            ) : (
              isLoginMode ? '🔓 Login' : '👤 Create Account'
            )}
          </button>

          {isLoginMode && (
            <button
              type="button"
              className="login-secondary-btn"
              onClick={handleGuestLogin}
              disabled={isSubmitting}
            >
              🚀 Continue in Test / Guest Mode
            </button>
          )}

          {!isLoginMode && (
            <button
              type="button"
              className="login-secondary-btn"
              onClick={toggleMode}
              disabled={isSubmitting}
            >
              ← Back to Login
            </button>
          )}

          <div className="login-footer-group">
            <div className="login-footer-text">
              {isLoginMode ? "Don't have an account? " : "Already have an account? "}
              <button type="button" className="login-footer-link" onClick={toggleMode}>
                {isLoginMode ? 'Sign Up' : 'Sign In'}
              </button>
            </div>
            
            {isLoginMode && (
              <div style={{ display: 'flex', gap: '16px', justifyContent: 'center' }}>
                <button type="button" className="login-footer-link" onClick={() => setShowPasswordReset(true)}>
                  Forgot Password?
                </button>
                <button type="button" className="login-footer-link danger" onClick={() => setShowRecoveryModal(true)}>
                  Recover Data
                </button>
              </div>
            )}
          </div>
        </form>
      </div>

      {/* Recovery Modal */}
      <Suspense fallback={<div className="modal-loading-overlay">Loading...</div>}>
        {showRecoveryModal && (
          <RecoveryModal onClose={() => setShowRecoveryModal(false)} />
        )}
      </Suspense>

      {/* Password Reset Modal */}
      {showPasswordReset && (
        <ModalShell 
          compact
          isOpen={showPasswordReset} 
          onClose={() => {
            setShowPasswordReset(false);
            setResetEmail('');
            setErrors({});
          }}
          title="Reset Password"
          icon="🔒"
        >
          <div className="bento-modal-grid" style={{ padding: '24px' }}>
            <div className="bento-modal-card full-width">
              <p style={{ margin: 0, color: 'var(--text-secondary)', fontSize: '14px', marginBottom: '16px' }}>
                Enter your username or email address and we'll send you a link to reset your password.
              </p>

              {errors.reset && (
                <div className="error-message" style={{ marginBottom: '16px' }}>
                  <span style={{ fontSize: '18px' }}>⚠️</span>
                  {errors.reset}
                </div>
              )}

              <div className="login-form-group">
                <label htmlFor="reset-email">Username or Email Address</label>
                <input
                  type="text"
                  id="reset-email"
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  className={`login-input ${errors.reset ? 'error' : ''}`}
                  placeholder="Enter your username or email"
                  autoComplete="username"
                  disabled={isResetting}
                />
              </div>
            </div>

            <div className="bento-modal-card full-width" style={{ background: 'transparent', padding: '0', boxShadow: 'none', border: 'none', display: 'flex', gap: '16px', marginTop: '8px' }}>
              <button
                type="button"
                className="bento-tile tile-action login-secondary-btn"
                style={{ flex: 1, padding: '16px', border: 'none' }}
                onClick={() => {
                  setShowPasswordReset(false);
                  setResetEmail('');
                  setErrors({});
                }}
                disabled={isResetting}
              >
                Cancel
              </button>
              <button
                type="button"
                className="bento-tile tile-action login-primary-btn"
                style={{ flex: 1, padding: '16px', border: 'none' }}
                onClick={handleResetPassword}
                disabled={isResetting}
              >
                {isResetting ? (
                  <>
                    <span className="btn-spinner"></span>
                    Sending...
                  </>
                ) : (
                  <>
                    <span>📧</span>
                    Send Reset Email
                  </>
                )}
              </button>
            </div>
          </div>
        </ModalShell>
      )}
    </div>
  );
};

export default LoginScreen;
