/**
 * SENTINEL JOURNALIST'S COMPASS - AUTH GUARD v2.3
 * Fast local check to prevent bootloops.
 */

(function() {
  console.log('[auth-guard] v2.3 Loaded.');
  
  const isLoginPage = window.location.pathname.includes('/login');

  // 1. If we are on the login page, do absolutely nothing. Let the user log in.
  if (isLoginPage) {
    return;
  }

  // 2. Find the session key
  const SESSION_KEY = (window.JC && window.JC.CONFIG && window.JC.CONFIG.SESSION_KEY) 
    ? window.JC.CONFIG.SESSION_KEY 
    : 'jcompass_session';

  let isValidSession = false;

  // 3. Check local storage
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      // Check if the session actually has a user or token attached
      if (parsed && (parsed.token || parsed.user || parsed.name)) {
        isValidSession = true;
      }
    }
  } catch (e) {
    console.warn('[auth-guard] Could not parse local session data.');
  }

  // 4. Decide whether to redirect
  if (!isValidSession) {
    console.log('[auth-guard] No valid local session found. Redirecting to login...');
    window.location.href = '/login';
  } else {
    console.log('[auth-guard] Valid local session found. Allowing access to app.');
  }
})();