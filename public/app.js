// Miller Lite Shithole Fraternity Tour - Frontend App

const API_BASE = '/millerlite/api';

// ============ SUPABASE AUTH ============

// Initialize Supabase client (values injected by server)
let supabaseClient = null;
let currentUser = null;
let currentPlayer = null;

async function initSupabase() {
  // Fetch Supabase config from server
  try {
    const response = await fetch(`${API_BASE}/config`);
    const config = await response.json();
    supabaseClient = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
    
    // Check for existing session
    const { data: { session } } = await supabaseClient.auth.getSession();
    if (session) {
      currentUser = session.user;
      await loadCurrentPlayer();
    }
    
    // Listen for auth changes
    supabaseClient.auth.onAuthStateChange(async (event, session) => {
      console.log('Auth event:', event);
      if (session) {
        currentUser = session.user;
        await loadCurrentPlayer();
      } else {
        currentUser = null;
        currentPlayer = null;
      }
      updateAuthUI();
    });
    
    updateAuthUI();
  } catch (error) {
    console.error('Error initializing Supabase:', error);
  }
}

async function loadCurrentPlayer() {
  if (!currentUser) return;
  try {
    const response = await fetch(`${API_BASE}/me`, {
      headers: { 'Authorization': `Bearer ${(await supabaseClient.auth.getSession()).data.session?.access_token}` }
    });
    if (response.ok) {
      currentPlayer = await response.json();
    }
  } catch (error) {
    console.error('Error loading current player:', error);
  }
}

function updateAuthUI() {
  const authBtn = document.getElementById('auth-btn');
  const picksNav = document.getElementById('picks-nav');
  
  if (currentUser && currentPlayer) {
    authBtn.textContent = currentPlayer.name;
    authBtn.classList.add('logged-in');
    picksNav.style.display = 'inline-block';
  } else if (currentUser) {
    authBtn.textContent = 'Link Account';
    authBtn.classList.add('logged-in');
    picksNav.style.display = 'none';
  } else {
    authBtn.textContent = 'Login';
    authBtn.classList.remove('logged-in');
    picksNav.style.display = 'none';
  }
}

// Show/hide auth forms
function showSignupForm() {
  document.getElementById('signup-form-container').style.display = 'block';
  document.getElementById('login-form-container').style.display = 'none';
  document.getElementById('user-menu-container').style.display = 'none';
  clearAuthMessages();
}

function showLoginForm() {
  document.getElementById('signup-form-container').style.display = 'none';
  document.getElementById('login-form-container').style.display = 'block';
  document.getElementById('user-menu-container').style.display = 'none';
  clearAuthMessages();
}

function showUserMenu() {
  document.getElementById('signup-form-container').style.display = 'none';
  document.getElementById('login-form-container').style.display = 'none';
  document.getElementById('user-menu-container').style.display = 'block';
  
  // Populate user info
  document.getElementById('user-menu-name').textContent = currentPlayer?.name || 'User';
  document.getElementById('user-menu-email').textContent = currentUser?.email || '';
}

function clearAuthMessages() {
  document.querySelectorAll('.auth-message').forEach(el => {
    el.className = 'auth-message';
    el.textContent = '';
  });
}

function showAuthMessage(containerId, message, isError = false) {
  const msgEl = document.getElementById(`${containerId}-message`);
  msgEl.className = `auth-message ${isError ? 'error' : 'success'}`;
  msgEl.textContent = message;
}

// Sign Up form handler
document.getElementById('signup-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('signup-name').value;
  const city = document.getElementById('signup-city').value;
  const email = document.getElementById('signup-email').value;
  const password = document.getElementById('signup-password').value;
  const submitBtn = e.target.querySelector('button[type="submit"]');
  
  submitBtn.disabled = true;
  submitBtn.textContent = 'Creating Account...';
  
  try {
    const response = await fetch(`${API_BASE}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name, city })
    });
    
    const result = await response.json();
    
    if (!response.ok) {
      throw new Error(result.error || 'Failed to create account');
    }
    
    showAuthMessage('signup', '✓ Account created! Signing you in...');
    
    // Auto-login after registration
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    
    // Close modal after short delay
    setTimeout(() => {
      document.getElementById('auth-modal').classList.remove('active');
    }, 1000);
    
  } catch (error) {
    showAuthMessage('signup', error.message, true);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Create Account';
  }
});

// Login form handler
document.getElementById('login-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = document.getElementById('login-email').value;
  const password = document.getElementById('login-password').value;
  const submitBtn = e.target.querySelector('button[type="submit"]');
  
  submitBtn.disabled = true;
  submitBtn.textContent = 'Signing In...';
  
  try {
    const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
    if (error) throw error;
    
    showAuthMessage('login', '✓ Signed in!');
    
    // Close modal after short delay
    setTimeout(() => {
      document.getElementById('auth-modal').classList.remove('active');
    }, 1000);
    
  } catch (error) {
    showAuthMessage('login', 'Invalid email or password', true);
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Sign In';
  }
});

// Magic link handler
document.getElementById('magic-link-btn')?.addEventListener('click', async () => {
  const email = document.getElementById('login-email').value;
  if (!email) {
    showAuthMessage('login', 'Enter your email first', true);
    return;
  }
  
  const btn = document.getElementById('magic-link-btn');
  btn.disabled = true;
  btn.textContent = 'Sending...';
  
  try {
    const response = await fetch(`${API_BASE}/auth/magic-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email })
    });
    
    const result = await response.json();
    
    if (!response.ok) {
      throw new Error(result.error || 'Failed to send magic link');
    }
    
    showAuthMessage('login', '✓ Check your email for the magic link!');
  } catch (error) {
    showAuthMessage('login', error.message, true);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send Magic Link Instead';
  }
});

// Switch between signup/login forms
document.getElementById('show-login')?.addEventListener('click', (e) => {
  e.preventDefault();
  showLoginForm();
});

document.getElementById('show-signup')?.addEventListener('click', (e) => {
  e.preventDefault();
  showSignupForm();
});

// Auth button click handler
document.getElementById('auth-btn')?.addEventListener('click', async () => {
  if (currentUser) {
    // Show user menu modal
    showUserMenu();
    document.getElementById('auth-modal').classList.add('active');
  } else {
    // Show auth modal (default to signup for new season)
    showSignupForm();
    document.getElementById('auth-modal').classList.add('active');
  }
});

// Sign out button handler
document.getElementById('signout-btn')?.addEventListener('click', async () => {
  const btn = document.getElementById('signout-btn');
  btn.disabled = true;
  btn.textContent = 'Signing out...';
  
  await supabaseClient.auth.signOut();
  
  // Reload the page to reset all state
  window.location.reload();
});

// ============ SEASON MANAGEMENT ============

let currentSeason = null;
let seasons = [];

async function loadSeasons() {
  try {
    const response = await fetch(`${API_BASE}/seasons`);
    seasons = await response.json();
    
    // Default to 2026 season
    currentSeason = 2026;
    
    // Populate dropdown
    const select = document.getElementById('season-select');
    select.innerHTML = seasons.map(s => `
      <option value="${s.year}" ${s.year === currentSeason ? 'selected' : ''}>
        ${s.name}
      </option>
    `).join('');
    
    // Add change listener
    select.addEventListener('change', (e) => {
      currentSeason = parseInt(e.target.value);
      // Reload current view
      const activeView = document.querySelector('.nav-btn.active')?.dataset.view;
      if (activeView === 'standings') loadStandings();
      if (activeView === 'tournaments') loadTournaments();
    });
    
  } catch (error) {
    console.error('Error loading seasons:', error);
  }
}

// Helper to get season query param
function getSeasonParam() {
  return currentSeason ? `?season=${currentSeason}` : '';
}

// Format currency
function formatMoney(amount) {
  if (amount >= 1000000) {
    return '$' + (amount / 1000000).toFixed(2) + 'M';
  } else if (amount >= 1000) {
    return '$' + (amount / 1000).toFixed(0) + 'K';
  }
  return '$' + amount.toLocaleString();
}

function formatMoneyFull(amount) {
  return '$' + amount.toLocaleString();
}

// Get initials from name
function getInitials(name) {
  return name.split(' ').map(n => n[0]).join('').substring(0, 2).toUpperCase();
}

// Shorten tournament names for display
function shortenTournamentName(name) {
  if (!name) return '';
  return name
    .replace('Waste Management', 'Waste Mgmt')
    .replace('Arnold Palmer Invitational', 'Arnold Palmer')
    .replace('The Players Championship', 'Players')
    .replace('RBC Heritage', 'RBC Heritage')
    .replace('AT&T Pebble Beach', 'Pebble Beach');
}

// Navigation
document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    const view = btn.dataset.view;
    
    // Update nav buttons
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    
    // Update views
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.getElementById(`${view}-view`).classList.add('active');
    
    // Load data if needed
    if (view === 'standings') loadStandings();
    if (view === 'tournaments') loadTournaments();
    if (view === 'picks') loadMyPicks();
  });
});

// ============ MY PICKS ============

// Store current tournament data for the searchable dropdown
let currentTournamentData = null;
let selectedGolferId = null;
let selectedGolferName = null;

async function loadMyPicks() {
  const container = document.getElementById('picks-container');
  const playerNameEl = document.getElementById('picks-player-name');
  
  if (!currentPlayer) {
    container.innerHTML = '<p>Please log in to view your picks.</p>';
    return;
  }
  
  playerNameEl.textContent = currentPlayer.name;
  container.innerHTML = '<div class="loading">Loading...</div>';
  
  // Reset selection state
  selectedGolferId = null;
  selectedGolferName = null;
  
  try {
    const token = (await supabaseClient.auth.getSession()).data.session?.access_token;
    const response = await fetch(`${API_BASE}/my-picks${getSeasonParam()}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    });
    const data = await response.json();
    
    // Find the next open tournament
    const nextOpen = data.tournaments.find(t => !t.is_locked);
    
    if (!nextOpen) {
      container.innerHTML = '<p>No open tournaments available. Check back later!</p>';
      return;
    }
    
    currentTournamentData = nextOpen;
    
    // Build season schedule from real tournament data
    const seasonSchedule = data.tournaments.map(t => {
      // Determine status: completed (has result), current (next open), or upcoming
      let status = 'upcoming';
      if (t.is_locked && t.current_pick) {
        status = 'completed';
      } else if (!t.is_locked && t.id === nextOpen?.id) {
        status = 'current';
      } else if (t.is_locked) {
        status = 'completed'; // Locked but no pick = still show as completed
      }
      
      // Get finish position
      let finish = null;
      if (t.made_cut === false) {
        finish = 'CUT';
      } else if (t.position_numeric) {
        finish = t.position_numeric;
      }
      
      return {
        tournament: shortenTournamentName(t.short_name),
        date: t.date_range || '',
        purse: t.purse,
        golfer: t.current_pick,
        finish: finish,
        earnings: t.pick_earnings || 0,
        status: status
      };
    });
    
    // Calculate totals
    const totalPurse = seasonSchedule.reduce((sum, t) => sum + t.purse, 0);
    const completedPurse = seasonSchedule.filter(t => t.status === 'completed').reduce((sum, t) => sum + t.purse, 0);
    const completedPct = Math.round((completedPurse / totalPurse) * 100);
    
    const scheduleHtml = `
      <div class="season-schedule">
        <div class="schedule-header">
          <h4>Season Schedule</h4>
          <div class="schedule-totals">
            <span class="total-progress">${formatMoney(completedPurse)} / ${formatMoney(totalPurse)}</span>
            <span class="total-pct">(${completedPct}% complete)</span>
          </div>
        </div>
        <div class="schedule-list">
          ${seasonSchedule.map(t => `
            <div class="schedule-item ${t.status} ${t.finish === 'CUT' ? 'missed-cut' : ''} ${t.finish === 1 ? 'winner' : ''}">
              <div class="schedule-tournament">
                <span class="schedule-tournament-name">${t.tournament}</span>
                <span class="schedule-tournament-meta">${t.date} · ${formatMoney(t.purse)}</span>
              </div>
              <div class="schedule-pick">
                ${t.status === 'completed' ? `
                  <span class="schedule-golfer">${t.golfer}</span>
                ` : t.status === 'current' ? `
                  <span class="schedule-golfer make-pick">Make Pick!</span>
                ` : `
                  <span class="schedule-golfer upcoming">-</span>
                `}
              </div>
              <div class="schedule-result">
                ${t.status === 'completed' ? `
                  <span class="schedule-finish">${t.finish === 'CUT' ? 'CUT' : (t.finish === 1 ? '🏆' : `T${t.finish}`)}</span>
                  <span class="schedule-earnings ${t.earnings > 0 ? 'positive' : ''}">${t.earnings > 0 ? formatMoney(t.earnings) : '-'}</span>
                ` : `
                  <span class="schedule-finish">-</span>
                  <span class="schedule-earnings">-</span>
                `}
              </div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    container.innerHTML = `
      <div class="pick-card">
        <div class="pick-card-header">
          <h4>${nextOpen.full_name}</h4>
          <span class="pick-status open">✓ Open for picks</span>
        </div>
        <div class="tournament-info">
          ${nextOpen.date_range ? `<span class="tournament-date">${nextOpen.date_range}</span>` : ''}
          ${nextOpen.purse ? `<span class="tournament-purse">Purse: $${Number(nextOpen.purse).toLocaleString()}</span>` : ''}
        </div>
        
        ${nextOpen.current_pick ? `
          <div class="current-pick-display">
            <span class="current-pick-label">Current pick:</span>
            <span class="current-pick-name">${nextOpen.current_pick}</span>
          </div>
        ` : ''}
        
        <div class="golfer-search-container">
          <label for="golfer-search">${nextOpen.current_pick ? 'Change your pick:' : 'Select a golfer:'}</label>
          <div class="search-input-wrapper">
            <input 
              type="text" 
              id="golfer-search" 
              placeholder="Type to search golfers..."
              autocomplete="off"
            >
            <div id="golfer-results" class="search-results"></div>
          </div>
          <div id="selected-golfer-preview" class="selected-preview" style="display: none;">
            <span class="preview-label">Selected:</span>
            <span class="preview-name" id="preview-golfer-name"></span>
            <button type="button" class="clear-selection" id="clear-selection">✕</button>
          </div>
          <button type="button" id="submit-pick-btn" class="submit-pick-btn" style="display: none;">
            Submit Pick
          </button>
        </div>
      </div>
      
      ${scheduleHtml}
    `;
    
    // Set up the searchable dropdown
    setupGolferSearch(nextOpen.field || [], nextOpen.id);
    
  } catch (error) {
    console.error('Error loading picks:', error);
    container.innerHTML = '<p>Error loading picks. Please try again.</p>';
  }
}

function setupGolferSearch(golfers, tournamentId) {
  const input = document.getElementById('golfer-search');
  const resultsContainer = document.getElementById('golfer-results');
  const previewContainer = document.getElementById('selected-golfer-preview');
  const previewName = document.getElementById('preview-golfer-name');
  const clearBtn = document.getElementById('clear-selection');
  const submitBtn = document.getElementById('submit-pick-btn');
  
  if (!input || !resultsContainer) return;
  
  let selectedIndex = -1;
  let filteredGolfers = [];
  
  function renderResults(results) {
    filteredGolfers = results;
    selectedIndex = -1;
    
    if (results.length === 0) {
      resultsContainer.innerHTML = '<div class="no-results">No golfers found</div>';
      resultsContainer.classList.add('visible');
      return;
    }
    
    resultsContainer.innerHTML = results.slice(0, 10).map((g, idx) => `
      <div class="search-result-item" data-id="${g.id}" data-index="${idx}">
        ${g.name}
      </div>
    `).join('');
    resultsContainer.classList.add('visible');
    
    // Add click handlers
    resultsContainer.querySelectorAll('.search-result-item').forEach(item => {
      item.addEventListener('click', () => {
        selectGolfer(item.dataset.id, item.textContent.trim());
      });
    });
  }
  
  function selectGolfer(golferId, golferName) {
    selectedGolferId = golferId;
    selectedGolferName = golferName;
    
    // Update UI
    input.value = '';
    input.style.display = 'none';
    resultsContainer.classList.remove('visible');
    
    previewName.textContent = golferName;
    previewContainer.style.display = 'flex';
    submitBtn.style.display = 'block';
  }
  
  function clearSelection() {
    selectedGolferId = null;
    selectedGolferName = null;
    
    input.value = '';
    input.style.display = 'block';
    previewContainer.style.display = 'none';
    submitBtn.style.display = 'none';
    input.focus();
  }
  
  function highlightResult(index) {
    const items = resultsContainer.querySelectorAll('.search-result-item');
    items.forEach((item, i) => {
      item.classList.toggle('highlighted', i === index);
    });
  }
  
  // Clear button
  clearBtn?.addEventListener('click', clearSelection);
  
  // Submit button
  submitBtn?.addEventListener('click', async () => {
    if (!selectedGolferId) return;
    
    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
    
    await submitPick(tournamentId, selectedGolferId);
  });
  
  // Input event - filter as user types
  input.addEventListener('input', (e) => {
    const query = e.target.value.toLowerCase().trim();
    
    if (query.length === 0) {
      resultsContainer.classList.remove('visible');
      return;
    }
    
    const filtered = golfers.filter(g => 
      g.name.toLowerCase().includes(query)
    );
    renderResults(filtered);
  });
  
  // Focus event - show all results
  input.addEventListener('focus', () => {
    if (input.value.trim().length > 0) {
      const query = input.value.toLowerCase().trim();
      const filtered = golfers.filter(g => g.name.toLowerCase().includes(query));
      renderResults(filtered);
    }
  });
  
  // Keyboard navigation
  input.addEventListener('keydown', (e) => {
    if (!resultsContainer.classList.contains('visible')) return;
    
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = Math.min(selectedIndex + 1, filteredGolfers.length - 1);
      highlightResult(selectedIndex);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIndex = Math.max(selectedIndex - 1, 0);
      highlightResult(selectedIndex);
    } else if (e.key === 'Enter' && selectedIndex >= 0) {
      e.preventDefault();
      const selected = filteredGolfers[selectedIndex];
      if (selected) {
        selectGolfer(selected.id, selected.name);
      }
    } else if (e.key === 'Escape') {
      resultsContainer.classList.remove('visible');
    }
  });
  
  // Click outside to close
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.golfer-search-container')) {
      resultsContainer.classList.remove('visible');
    }
  });
}

async function submitPick(tournamentId, golferId) {
  if (!golferId) return;
  
  try {
    const token = (await supabaseClient.auth.getSession()).data.session?.access_token;
    const response = await fetch(`${API_BASE}/my-picks`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ tournament_id: tournamentId, golfer_id: parseInt(golferId) })
    });
    
    if (!response.ok) {
      const error = await response.json();
      alert(error.error || 'Failed to submit pick');
      return;
    }
    
    // Reload picks to reflect change
    loadMyPicks();
  } catch (error) {
    console.error('Error submitting pick:', error);
    alert('Failed to submit pick');
  }
}

// Modal handling
document.querySelectorAll('.modal-backdrop, .modal-close').forEach(el => {
  el.addEventListener('click', () => {
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
  });
});

// ============ STANDINGS ============

async function loadStandings() {
  const tbody = document.getElementById('standings-body');
  
  tbody.innerHTML = '<tr><td colspan="8" class="loading">Loading...</td></tr>';
  
  try {
    const response = await fetch(`${API_BASE}/standings${getSeasonParam()}`);
    const standings = await response.json();
    
    if (standings.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8">No data available for this season</td></tr>';
      return;
    }
    
    // All players in table
    const leader = standings[0].total_winnings;
    tbody.innerHTML = standings.map((player, idx) => {
      const rank = idx + 1;
      let diff = '-';
      if (rank !== 1 && leader > 0) {
        diff = ((player.total_winnings - leader) / leader * 100).toFixed(1) + '%';
      }
      const diffClass = rank === 1 || leader === 0 ? '' : 'diff-negative';
      
      // Position change formatting
      const posChange = player.position_change || 0;
      let moveDisplay = '-';
      let moveClass = '';
      if (posChange > 0) {
        moveDisplay = `▲${posChange}`;
        moveClass = 'move-up';
      } else if (posChange < 0) {
        moveDisplay = `▼${Math.abs(posChange)}`;
        moveClass = 'move-down';
      }
      
      return `
        <tr data-player-id="${player.id}">
          <td class="rank-col"><span class="rank-number ${rank <= 3 ? 'top-3' : ''}">${rank}</span></td>
          <td class="player-col">${player.name}</td>
          <td class="city-col">${player.city || '-'}</td>
          <td class="earnings-col">${formatMoney(player.total_earnings)}</td>
          <td class="bonus-col">${formatMoney(player.total_bonus)}</td>
          <td class="total-col">${formatMoney(player.total_winnings)}</td>
          <td class="move-col ${moveClass}">${moveDisplay}</td>
          <td class="diff-col ${diffClass}">${diff}</td>
        </tr>
      `;
    }).join('');
    
    // Add click handlers to table rows
    tbody.querySelectorAll('tr').forEach(row => {
      row.addEventListener('click', () => openPlayerModal(row.dataset.playerId));
    });
    
  } catch (error) {
    console.error('Error loading standings:', error);
    tbody.innerHTML = '<tr><td colspan="7">Error loading standings</td></tr>';
  }
}

// ============ TOURNAMENTS ============

// Global state for tournaments data and sorting
let tournamentsData = {
  matrixData: null,
  picksData: null,
  statsData: null,
  sortColumn: 'total',
  sortDirection: 'desc',
  playerOrder: [] // Array of player names in sorted order
};

// Get shade class based on winnings (10 levels)
const getShadeClass = (val) => {
  if (val >= 7000000) return 'win-10';
  if (val >= 5000000) return 'win-9';
  if (val >= 4000000) return 'win-8';
  if (val >= 3000000) return 'win-7';
  if (val >= 2500000) return 'win-6';
  if (val >= 2000000) return 'win-5';
  if (val >= 1500000) return 'win-4';
  if (val >= 1000000) return 'win-3';
  if (val >= 750000) return 'win-2';
  if (val >= 500000) return 'win-1';
  return '';
};

function sortPlayers() {
  const { matrixData, sortColumn, sortDirection } = tournamentsData;
  const players = [...matrixData.players];
  
  players.sort((a, b) => {
    let aVal, bVal;
    
    if (sortColumn === 'name') {
      aVal = a.name.toLowerCase();
      bVal = b.name.toLowerCase();
      return sortDirection === 'asc' ? aVal.localeCompare(bVal) : bVal.localeCompare(aVal);
    } else if (sortColumn === 'total') {
      aVal = a.total_winnings;
      bVal = b.total_winnings;
    } else {
      // Tournament column
      aVal = a.tournaments[sortColumn] || 0;
      bVal = b.tournaments[sortColumn] || 0;
    }
    
    if (sortDirection === 'asc') {
      return aVal - bVal;
    } else {
      return bVal - aVal;
    }
  });
  
  tournamentsData.playerOrder = players.map(p => p.name);
  return players;
}

function handleSort(column) {
  if (tournamentsData.sortColumn === column) {
    // Toggle direction
    tournamentsData.sortDirection = tournamentsData.sortDirection === 'desc' ? 'asc' : 'desc';
  } else {
    tournamentsData.sortColumn = column;
    tournamentsData.sortDirection = column === 'name' ? 'asc' : 'desc';
  }
  renderTournamentsTables();
}

function renderTournamentsTables() {
  const container = document.getElementById('tournaments-container');
  const { matrixData, picksData, statsData, sortColumn, sortDirection } = tournamentsData;
  const { tournaments } = matrixData;
  const stats = matrixData.tournamentStats;
  
  // Sort players
  const sortedPlayers = sortPlayers();
  const playerOrder = tournamentsData.playerOrder;
  
  // Sort picks and stats players by the same order
  const sortedPickPlayers = [...picksData.players].sort((a, b) => {
    return playerOrder.indexOf(a.name) - playerOrder.indexOf(b.name);
  });
  
  const sortedStatsPlayers = [...statsData.players].sort((a, b) => {
    return playerOrder.indexOf(a.name) - playerOrder.indexOf(b.name);
  });
  
  // Helper to get sort indicator
  const getSortIndicator = (col) => {
    if (sortColumn === col) {
      return sortDirection === 'desc' ? ' ▼' : ' ▲';
    }
    return '';
  };
  
  const getSortClass = (col) => {
    return sortColumn === col ? 'sorted' : '';
  };
  
  container.innerHTML = `
    <h3 class="table-title">Winnings by Tournament</h3>
    <div class="matrix-table-wrapper">
      <table class="matrix-table" id="winnings-table">
        <thead>
          <tr>
            <th class="sticky-col name-col sortable ${getSortClass('name')}" data-sort="name">Player${getSortIndicator('name')}</th>
            <th class="sticky-col total-col sortable ${getSortClass('total')}" data-sort="total">Total${getSortIndicator('total')}</th>
            ${tournaments.map(t => `<th class="tournament-col sortable ${getSortClass(t)}" data-sort="${t}">${t}${getSortIndicator(t)}</th>`).join('')}
          </tr>
          <tr class="info-row date-row">
            <th class="sticky-col name-col"></th>
            <th class="sticky-col total-col"></th>
            ${tournaments.map(t => `<th class="tournament-col">${stats[t].date}</th>`).join('')}
          </tr>
          <tr class="info-row purse-row">
            <th class="sticky-col name-col">Purse</th>
            <th class="sticky-col total-col">${formatMoney(matrixData.totalPurse)}</th>
            ${tournaments.map(t => `<th class="tournament-col">${formatMoney(stats[t].purse)}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${sortedPlayers.map((player, idx) => `
            <tr>
              <td class="sticky-col name-col">${player.name}</td>
              <td class="sticky-col total-col">${formatMoney(player.total_winnings)}</td>
              ${tournaments.map(t => {
                const val = player.tournaments[t] || 0;
                const shadeClass = getShadeClass(val);
                return `<td class="tournament-col ${val === 0 ? 'zero' : ''} ${shadeClass}">${val > 0 ? formatMoney(val) : '-'}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    
    <h3 class="table-title" style="margin-top: 2rem;">Golfer Selections</h3>
    <div class="matrix-table-wrapper">
      <table class="matrix-table picks-matrix">
        <thead>
          <tr>
            <th class="sticky-col name-col">Player</th>
            ${picksData.tournaments.map(t => `<th class="tournament-col">${t}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          ${sortedPickPlayers.map((player, idx) => `
            <tr>
              <td class="sticky-col name-col">${player.name}</td>
              ${picksData.tournaments.map(t => {
                const golfer = player.picks[t];
                return `<td class="tournament-col ${!golfer ? 'zero' : ''}">${golfer || '-'}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
    
    <h3 class="table-title" style="margin-top: 2rem;">Player Statistics</h3>
    <div class="matrix-table-wrapper">
      <table class="matrix-table stats-matrix">
        <thead>
          <tr>
            <th class="sticky-col name-col">Player</th>
            <th class="sticky-col stat-col">Avg</th>
            <th class="sticky-col stat-col">Cut %</th>
            ${statsData.tournaments.map(t => `<th class="tournament-col">${t}</th>`).join('')}
          </tr>
        </thead>
        <tbody>
          <tr class="summary-row">
            <td class="sticky-col name-col summary-label">Top Finish</td>
            <td class="sticky-col stat-col"></td>
            <td class="sticky-col stat-col"></td>
            ${statsData.tournaments.map(t => {
              const summary = statsData.tournamentSummary[t];
              return `<td class="tournament-col">${summary?.topFinish || '-'}</td>`;
            }).join('')}
          </tr>
          <tr class="summary-row">
            <td class="sticky-col name-col summary-label">Avg Finish</td>
            <td class="sticky-col stat-col"></td>
            <td class="sticky-col stat-col"></td>
            ${statsData.tournaments.map(t => {
              const summary = statsData.tournamentSummary[t];
              return `<td class="tournament-col">${summary?.avgFinish || '-'}</td>`;
            }).join('')}
          </tr>
          <tr class="summary-row">
            <td class="sticky-col name-col summary-label">Cut Rate</td>
            <td class="sticky-col stat-col"></td>
            <td class="sticky-col stat-col"></td>
            ${statsData.tournaments.map(t => {
              const summary = statsData.tournamentSummary[t];
              return `<td class="tournament-col">${summary?.cutRate || '-'}</td>`;
            }).join('')}
          </tr>
          ${sortedStatsPlayers.map(player => `
            <tr>
              <td class="sticky-col name-col">${player.name}</td>
              <td class="sticky-col stat-col">${player.avg_finish || '-'}</td>
              <td class="sticky-col stat-col">${player.cut_rate}</td>
              ${statsData.tournaments.map(t => {
                const finish = player.finishes[t];
                const isMissedCut = finish === 85;
                return `<td class="tournament-col ${isMissedCut ? 'missed-cut' : ''}">${finish || '-'}</td>`;
              }).join('')}
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
  
  // Add click handlers for sortable headers
  container.querySelectorAll('.sortable').forEach(th => {
    th.addEventListener('click', () => {
      handleSort(th.dataset.sort);
    });
  });
}

async function loadTournaments() {
  const container = document.getElementById('tournaments-container');
  container.innerHTML = '<div class="loading">Loading tournaments</div>';
  
  try {
    const seasonParam = getSeasonParam();
    const [matrixRes, picksRes, statsRes] = await Promise.all([
      fetch(`${API_BASE}/standings/matrix${seasonParam}`),
      fetch(`${API_BASE}/standings/picks-matrix${seasonParam}`),
      fetch(`${API_BASE}/standings/player-stats${seasonParam}`)
    ]);
    
    tournamentsData.matrixData = await matrixRes.json();
    tournamentsData.picksData = await picksRes.json();
    tournamentsData.statsData = await statsRes.json();
    
    // Reset sort to default
    tournamentsData.sortColumn = 'total';
    tournamentsData.sortDirection = 'desc';
    
    renderTournamentsTables();
    
  } catch (error) {
    console.error('Error loading tournaments:', error);
    container.innerHTML = '<p>Error loading tournaments</p>';
  }
}

async function openTournamentModal(tournamentId) {
  const modal = document.getElementById('tournament-modal');
  const body = document.getElementById('tournament-modal-body');
  
  modal.classList.add('active');
  body.innerHTML = '<div class="loading">Loading tournament data</div>';
  
  try {
    const [tournamentsRes, picksRes] = await Promise.all([
      fetch(`${API_BASE}/tournaments`),
      fetch(`${API_BASE}/tournaments/${tournamentId}/picks`)
    ]);
    
    const tournaments = await tournamentsRes.json();
    const picks = await picksRes.json();
    const tournament = tournaments.find(t => t.id == tournamentId);
    
    body.innerHTML = `
      <div class="modal-header">
        <h3>${tournament.full_name}</h3>
        <p>${tournament.course || ''} • ${tournament.date_range || ''}</p>
        <p style="margin-top: 0.5rem; color: var(--green-primary); font-weight: 600; font-size: 1.1rem;">
          Purse: ${formatMoneyFull(tournament.purse)}
        </p>
      </div>
      
      <h4 style="color: var(--green-dark); margin-bottom: 1rem; font-weight: 600;">Fantasy Picks</h4>
      
      <table class="picks-table">
        <thead>
          <tr>
            <th>Player</th>
            <th>Golfer Picked</th>
            <th>Finish</th>
            <th style="text-align: right;">Earnings</th>
            <th style="text-align: right;">Bonus</th>
            <th style="text-align: right;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${picks.map(p => `
            <tr class="${!p.made_cut ? 'cut' : ''}">
              <td>${p.player_name}</td>
              <td>${p.golfer_name}</td>
              <td>${p.position || '-'}</td>
              <td style="text-align: right;">${formatMoney(p.base_earnings)}</td>
              <td style="text-align: right;">${formatMoney(p.bonus)}</td>
              <td style="text-align: right; color: var(--green-primary); font-weight: 600;">${formatMoney(p.total)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    
  } catch (error) {
    console.error('Error loading tournament:', error);
    body.innerHTML = '<p>Error loading tournament data</p>';
  }
}

// ============ PLAYERS ============

async function loadPlayers() {
  const grid = document.getElementById('players-grid');
  grid.innerHTML = '<div class="loading">Loading players</div>';
  
  try {
    const response = await fetch(`${API_BASE}/standings`);
    const players = await response.json();
    
    grid.innerHTML = players.map((player, idx) => `
      <div class="player-card" data-player-id="${player.id}">
        <div class="avatar">${getInitials(player.name)}</div>
        <h3>${player.name}</h3>
        <div class="player-city">${player.city || 'Unknown'}</div>
        <div class="player-rank">Rank #${idx + 1}</div>
        <div class="player-winnings">${formatMoney(player.total_winnings)}</div>
      </div>
    `).join('');
    
    // Add click handlers
    grid.querySelectorAll('.player-card').forEach(card => {
      card.addEventListener('click', () => openPlayerModal(card.dataset.playerId));
    });
    
  } catch (error) {
    console.error('Error loading players:', error);
    grid.innerHTML = '<p>Error loading players</p>';
  }
}

async function openPlayerModal(playerId) {
  const modal = document.getElementById('player-modal');
  const body = document.getElementById('player-modal-body');
  
  modal.classList.add('active');
  body.innerHTML = '<div class="loading">Loading player data</div>';
  
  try {
    const response = await fetch(`${API_BASE}/players/${playerId}${getSeasonParam()}`);
    const player = await response.json();
    
    body.innerHTML = `
      <div class="modal-header">
        <h3>${player.name}</h3>
        <p>${player.city || 'Unknown City'}</p>
      </div>
      
      <div class="player-stats">
        <div class="stat-box">
          <div class="stat-value">${formatMoney(player.total_winnings)}</div>
          <div class="stat-label">Total Winnings</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${formatMoney(player.total_earnings)}</div>
          <div class="stat-label">Earnings</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${formatMoney(player.total_bonus)}</div>
          <div class="stat-label">Bonuses</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${player.tournaments_played}</div>
          <div class="stat-label">Tournaments</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${player.avg_finish}</div>
          <div class="stat-label">Avg Finish</div>
        </div>
        <div class="stat-box">
          <div class="stat-value">${player.cut_rate}%</div>
          <div class="stat-label">Miss Cut Rate</div>
        </div>
      </div>
      
      <h4 style="color: var(--green-dark); margin-bottom: 1rem; font-weight: 600;">Tournament History</h4>
      
      <table class="picks-table">
        <thead>
          <tr>
            <th>Tournament</th>
            <th>Golfer Picked</th>
            <th>Finish</th>
            <th style="text-align: right;">Earnings</th>
            <th style="text-align: right;">Bonus</th>
            <th style="text-align: right;">Total</th>
          </tr>
        </thead>
        <tbody>
          ${player.picks.map(p => `
            <tr class="${!p.made_cut ? 'cut' : ''}">
              <td>${p.tournament_name}</td>
              <td>${p.golfer_name}</td>
              <td>${p.position || '-'}</td>
              <td style="text-align: right;">${formatMoney(p.base_earnings)}</td>
              <td style="text-align: right;">${formatMoney(p.bonus)}</td>
              <td style="text-align: right; color: var(--green-primary); font-weight: 600;">${formatMoney(p.total)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    `;
    
  } catch (error) {
    console.error('Error loading player:', error);
    body.innerHTML = '<p>Error loading player data</p>';
  }
}

// ============ INIT ============

// Load seasons first, then standings on page load
document.addEventListener('DOMContentLoaded', async () => {
  await initSupabase();
  await loadSeasons();
  loadStandings();
});

// Keyboard shortcut to close modals
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal').forEach(m => m.classList.remove('active'));
  }
});

