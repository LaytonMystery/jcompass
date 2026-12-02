/**
 * SENTINEL JOURNALIST'S COMPASS - AUTH GUARD v2.1
 * Bulletproof version to prevent redirect loops on the login page.
 */

(function() {
  console.log('[auth-guard] v2.1 Loaded.');
  
  const SESSION_KEY = (window.JC && window.JC.CONFIG && window.JC.CONFIG.SESSION_KEY) ? window.JC.CONFIG.SESSION_KEY : 'jcompass_session';
  const isLoginPage = window.location.pathname.includes('/login');

  // 1. If we are already on the login page, DO NOTHING. Let the user log in.
  if (isLoginPage) {
    console.log('[auth-guard] On login page. Guard suspended.');
    return;
  }

  // 2. Get the token
  let hasToken = false;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      hasToken = !!(parsed && (parsed.token || parsed.user || parsed));
    }
  } catch (e) {
    console.warn('[auth-guard] Could not parse session data');
  }

  // 3. If not on login page and NO token, redirect to login
  if (!hasToken) {
    console.log('[auth-guard] No token found. Redirecting to login...');
    window.location.href = '/login';
    return;
  }

  // 4. If we have a token, try to verify it, but DO NOT logout on NetworkError
  const apiUrl = (window.JC && window.JC.CONFIG && window.JC.CONFIG.API_URL) ? window.JC.CONFIG.API_URL : 'https://your-api-url.com/verify';
  
  fetch(apiUrl, {
    method: 'GET',
    headers: {
      'Authorization': 'Bearer ' + (JSON.parse(localStorage.getItem(SESSION_KEY)).token || '')
    }
  })
  .then(res => {
    if (res.status === 401) {
      console.warn('[auth-guard] Server says token is invalid. Logging out.');
      localStorage.removeItem(SESSION_KEY);
      window.location.href = '/login';
    } else {
      console.log('[auth-guard] Session valid.');
    }
  })
  .catch(err => {
    // THIS IS THE FIX: Network errors do NOT log the user out.
    console.warn('[auth-guard] Network error during verification. Allowing offline access.', err.message);
  });

})();