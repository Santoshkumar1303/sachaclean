/**
 * Main Application Logic
 * Handles UI routing, interactions, map integration, and AI detection
 */

// --- Global State ---
let map = null;
let currentMarkers = [];
let cameraStream = null;
let aiModel = null;
let capturedImageDataUrl = null;
let capturedLocation = null;

// --- Utility Functions ---

const $ = (id) => document.getElementById(id);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function showToast(message, type = 'info') {
    const container = $('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;

    let icon = 'ph-info';
    if (type === 'success') icon = 'ph-check-circle';
    if (type === 'error') icon = 'ph-warning-circle';

    toast.innerHTML = `<i class="ph ${icon}"></i><span>${message}</span>`;
    container.appendChild(toast);

    // Trigger animation
    setTimeout(() => toast.classList.add('show'), 100);

    // Remove after 3 seconds
    setTimeout(() => {
        toast.classList.remove('show');
        setTimeout(() => toast.remove(), 300);
    }, 3000);
}

function getStatusBadge(status) {
    const labels = {
        'pending': 'Pending',
        'assigned': 'Assigned',
        'progress': 'In Progress',
        'completed': 'Completed'
    };
    return `<span class="badge badge-${status.toLowerCase()}">${labels[status.toLowerCase()]}</span>`;
}

function getPriorityBadge(priority) {
    return `<span class="badge badge-${priority.toLowerCase()}">${priority.toUpperCase()}</span>`;
}

// --- View Router ---

const Views = {
    LOADING: 'view-loading',
    LOGIN: 'view-login',
    MAIN: 'view-main'
};

function switchView(viewId) {
    document.querySelectorAll('.view').forEach(el => el.classList.remove('active-view'));
    $(viewId).classList.add('active-view');
}

// --- Init Application ---

async function initApp() {
    // Check if user is already logged in
    const user = db.getCurrentUser();

    if (user) {
        setupMainLayout(user);
        switchView(Views.MAIN);
    } else {
        switchView(Views.LOGIN);
    }

    // Pre-load AI Model silently
    try {
        console.log("Loading MobileNet model...");
        aiModel = await mobilenet.load();
        console.log("Model loaded successfully.");
    } catch (err) {
        console.error("Failed to load AI model:", err);
    }
}

// --- Login & Auth ---

// Setup role selector
document.querySelectorAll('.role-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
        document.querySelectorAll('.role-btn').forEach(b => b.classList.remove('active'));
        e.target.classList.add('active');

        const role = e.target.dataset.role;
        const emailInput = $('login-email');

        // Auto-fill demo credentials
        if (role === 'user') emailInput.value = 'user@demo.com';
        if (role === 'municipality') emailInput.value = 'muni@demo.com';
        if (role === 'admin') emailInput.value = 'admin@demo.com';

        $('demo-credentials').innerHTML = `<span class="cred-pill">${emailInput.value}</span>`;
    });
});

$('login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = $('login-email').value;
    const password = $('login-password').value;

    // Show brief loading
    const btn = e.target.querySelector('button');
    const originalText = btn.innerHTML;
    btn.innerHTML = '<i class="ph ph-spinner spin"></i> Authenticating...';
    btn.disabled = true;

    setTimeout(() => {
        const user = db.login(email, password);
        if (user) {
            showToast('Login successful!', 'success');
            setupMainLayout(user);
            switchView(Views.MAIN);
        } else {
            showToast('Invalid credentials.', 'error');
            btn.innerHTML = originalText;
            btn.disabled = false;
        }
    }, 200);
});

$('btn-logout').addEventListener('click', () => {
    db.logout();
    switchView(Views.LOGIN);

    // Reset login form button
    const btn = $('login-form').querySelector('button');
    btn.innerHTML = 'Login to Dashboard';
    btn.disabled = false;
});

// --- Main Layout Setup ---

function setupMainLayout(user) {
    // Setup Profile Info
    $('nav-avatar').textContent = user.avatar || user.name.charAt(0);
    $('nav-user-name').textContent = user.name;
    $('nav-user-role').textContent = user.role.charAt(0).toUpperCase() + user.role.slice(1);

    // Setup Navigation based on role
    const navMenu = $('sidebar-nav');
    navMenu.innerHTML = '';

    if (user.role === 'user') {
        navMenu.innerHTML = `
            <li class="nav-item"><a href="#" class="nav-link active" data-page="user-dashboard"><i class="ph ph-squares-four"></i> Dashboard</a></li>
            <li class="nav-item"><a href="#" class="nav-link" data-page="report-waste"><i class="ph ph-camera"></i> Report Waste</a></li>
            <li class="nav-item"><a href="#" class="nav-link" data-page="my-complaints"><i class="ph ph-clipboard-text"></i> My Complaints</a></li>
            <li class="nav-item"><a href="#" class="nav-link" data-page="live-map"><i class="ph ph-map-pin"></i> Live Map</a></li>
        `;
        loadPage('user-dashboard');
    }
    else if (user.role === 'municipality') {
        navMenu.innerHTML = `
            <li class="nav-item"><a href="#" class="nav-link active" data-page="muni-dashboard"><i class="ph ph-squares-four"></i> Tasks Overview</a></li>
            <li class="nav-item"><a href="#" class="nav-link" data-page="muni-map"><i class="ph ph-map-pin"></i> Zone Map</a></li>
        `;
        loadPage('muni-dashboard');
    }
    else if (user.role === 'admin') {
        navMenu.innerHTML = `
            <li class="nav-item"><a href="#" class="nav-link active" data-page="admin-dashboard"><i class="ph ph-chart-line-up"></i> System Analytics</a></li>
            <li class="nav-item"><a href="#" class="nav-link" data-page="admin-complaints"><i class="ph ph-database"></i> All Records</a></li>
        `;
        loadPage('admin-dashboard');
    }

    // Navbar Events
    navMenu.querySelectorAll('.nav-link').forEach(link => {
        link.addEventListener('click', (e) => {
            e.preventDefault();
            navMenu.querySelectorAll('.nav-link').forEach(l => l.classList.remove('active'));
            e.currentTarget.classList.add('active');

            // Close mobile menu
            $('sidebar').classList.remove('open');

            loadPage(e.currentTarget.dataset.page);
        });
    });

    // Count pending notifications
    updateNotifications(user);
}

function updateNotifications(user) {
    let count = 0;
    if (user.role === 'user') {
        // Count recently resolved
        count = db.getComplaints({ userId: user.id, status: 'completed' }).filter(c => !c.feedback).length;
    } else if (user.role === 'municipality') {
        count = db.getComplaints({ municipalityId: user.id, status: 'pending' }).length
            + db.getComplaints({ municipalityId: user.id, status: 'assigned' }).length;
    }
    $('notification-badge').textContent = count;
    $('notification-badge').style.display = count > 0 ? 'flex' : 'none';
}

// Mobile sidebar toggle
$('mobile-menu-toggle').addEventListener('click', () => {
    $('sidebar').classList.add('open');
});
$('mobile-menu-close').addEventListener('click', () => {
    $('sidebar').classList.remove('open');
});

// --- Page Renderer ---

function loadPage(pageId) {
    const container = $('page-content');
    const user = db.getCurrentUser();

    // Stop camera if leaving report tab
    if (pageId !== 'report-waste') stopCamera();

    // Destroy map if exists to prevent memory leaks wrapper issues
    if (map) {
        map.remove();
        map = null;
    }

    container.innerHTML = '<div class="flex-center h-100"><i class="ph ph-spinner spin loader-icon"></i></div>';

    setTimeout(() => {
        switch (pageId) {
            // -- User Pages --
            case 'user-dashboard': renderUserDashboard(container, user); break;
            case 'report-waste': renderReportWaste(container, user); break;
            case 'my-complaints': renderMyComplaints(container, user); break;
            case 'live-map': renderLiveMap(container, user); break;

            // -- Muni Pages --
            case 'muni-dashboard': renderMuniDashboard(container, user); break;
            case 'muni-map': renderMuniMap(container, user); break;

            // -- Admin Pages --
            case 'admin-dashboard': renderAdminDashboard(container); break;
            case 'admin-complaints': renderAdminComplaints(container); break;

            default: container.innerHTML = '<h2>Page Not Found</h2>';
        }
    }, 10); // Tiny delay for smooth transition

    // Update Title
    const activeLinkText = document.querySelector('.nav-link.active').textContent;
    $('page-title').textContent = activeLinkText.trim();
}

// ============================================================================
// VIEW: USER DASHBOARD
// ============================================================================
function renderUserDashboard(container, user) {
    const complaints = db.getComplaints({ userId: user.id });
    const pending = complaints.filter(c => ['pending', 'assigned', 'progress'].includes(c.status)).length;
    const resolved = complaints.filter(c => c.status === 'completed').length;

    const recentListHtml = complaints.slice(0, 3).map(c => `
        <div class="list-item">
            <div class="item-main">
                <img src="${c.imageUrl}" class="item-img" alt="Waste image">
                <div>
                    <div class="fw-500">${c.location.address}</div>
                    <div class="text-sm text-muted">${new Date(c.timestamp).toLocaleDateString()}</div>
                </div>
            </div>
            <div>${getStatusBadge(c.status)}</div>
        </div>
    `).join('') || '<p class="text-muted p-3">No recent complaints.</p>';

    container.innerHTML = `
        <div class="dashboard-grid">
            <div class="card stat-card">
                <div class="stat-icon"><i class="ph ph-file-text"></i></div>
                <div class="stat-details">
                    <h3>${complaints.length}</h3>
                    <p>Total Reports</p>
                </div>
            </div>
            <div class="card stat-card">
                <div class="stat-icon text-warning"><i class="ph ph-clock"></i></div>
                <div class="stat-details">
                    <h3>${pending}</h3>
                    <p>In Progress</p>
                </div>
            </div>
            <div class="card stat-card">
                <div class="stat-icon text-success"><i class="ph ph-check-circle"></i></div>
                <div class="stat-details">
                    <h3>${resolved}</h3>
                    <p>Resolved</p>
                </div>
            </div>
        </div>

        <div class="card mt-4">
            <div class="flex justify-between align-center mb-3">
                <h3>Recent Activities</h3>
                <button class="btn btn-ghost btn-sm" onclick="document.querySelector('[data-page=my-complaints]').click()">View All</button>
            </div>
            <div class="list-container">
                ${recentListHtml}
            </div>
        </div>
        
        <div class="mt-4 flex justify-end">
            <button class="btn btn-primary" onclick="document.querySelector('[data-page=report-waste]').click()">
                <i class="ph ph-plus-circle"></i> Report New Waste
            </button>
        </div>
    `;
}

// ============================================================================
// VIEW: REPORT WASTE (GEO-CAMERA + AI)
// ============================================================================
function renderReportWaste(container, user) {
    container.innerHTML = `
        <div class="card" style="max-width: 800px; margin: 0 auto;">
            
            <div class="wizard-steps">
                <div class="step active" id="step-1-icon">1</div>
                <div class="step" id="step-2-icon">2</div>
                <div class="step" id="step-3-icon">3</div>
            </div>

            <!-- Step 1: Camera -->
            <div id="step-1">
                <h3 class="text-center mb-2">Capture Image</h3>
                <p class="text-center text-muted mb-4">Please grant camera and location permissions</p>
                
                <div class="camera-container">
                    <video id="camera-video" autoplay playsinline></video>
                    <canvas id="camera-canvas"></canvas>
                    <div class="camera-overlay">
                        <button class="capture-btn" id="btn-capture"></button>
                    </div>
                </div>
                
                <div id="location-status" class="text-center mt-3 text-sm text-secondary">
                    <i class="ph ph-spinner spin"></i> Finding GPS location...
                </div>
            </div>

            <!-- Step 2: AI Analysis & Details -->
            <div id="step-2" style="display: none;">
                <h3 class="text-center mb-2">Details & Analysis</h3>
                
                <div class="flex flex-column gap-3 mt-4">
                    <div style="height: 200px; border-radius: 8px; overflow: hidden;">
                        <img id="preview-image" style="width:100%; height:100%; object-fit:cover;" />
                    </div>
                    
                    <div class="ai-results active">
                        <div class="flex justify-between align-center">
                            <strong><i class="ph ph-cpu"></i> AI Waste Analysis</strong>
                            <span id="ai-status" class="text-xs badge"><i class="ph ph-spinner spin"></i> Analyzing...</span>
                        </div>
                        <div class="mt-2 text-primary" id="ai-result-categories">
                            <!-- Injected by TF -->
                        </div>
                    </div>

                    <div class="input-group">
                        <label>Location</label>
                        <div class="input-wrapper">
                            <i class="ph ph-map-pin"></i>
                            <input type="text" id="report-address" placeholder="e.g., Near MG Road Metro Station" required>
                        </div>
                        <small class="text-muted">GPS coordinates added automatically</small>
                    </div>

                    <div class="input-group">
                        <label>Description (Optional)</label>
                        <textarea id="report-desc" placeholder="Add more details about the situation..."></textarea>
                    </div>

                    <div class="input-group">
                        <label>Priority</label>
                        <div class="input-wrapper">
                            <i class="ph ph-flag"></i>
                            <select id="report-priority">
                                <option value="normal">Normal</option>
                                <option value="high">High</option>
                                <option value="urgent">Urgent</option>
                            </select>
                        </div>
                    </div>

                    <div class="flex gap-2 mt-2">
                        <button class="btn btn-secondary flex-1" id="btn-retake">Retake Photo</button>
                        <button class="btn btn-primary flex-1" id="btn-next-step">Continue <i class="ph ph-arrow-right"></i></button>
                    </div>
                </div>
            </div>

            <!-- Step 3: Map Confirmation -->
            <div id="step-3" style="display: none;">
                <h3 class="text-center mb-2">Confirm Location</h3>
                <p class="text-center text-muted mb-4">You can drag the pin to adjust the exact spot</p>
                
                <div id="picker-map" class="map-container mb-4"></div>
                
                <button class="btn btn-primary w-100" id="btn-submit-report">
                    <i class="ph ph-paper-plane-right"></i> Submit Report
                </button>
            </div>

        </div>
    `;

    // Initialize Camera and Geolocation
    startCamera();

    // Bind Events
    $('btn-capture').addEventListener('click', captureMedia);
    $('btn-retake').addEventListener('click', () => {
        $('step-2').style.display = 'none';
        $('step-1').style.display = 'block';
        $('step-2-icon').classList.remove('active');
        $('step-1-icon').classList.add('active');
        startCamera();
    });

    $('btn-next-step').addEventListener('click', () => {
        $('step-2').style.display = 'none';
        $('step-3').style.display = 'block';
        $('step-2-icon').classList.add('completed');
        $('step-2-icon').classList.remove('active');
        $('step-3-icon').classList.add('active');
        initPickerMap();
    });

    $('btn-submit-report').addEventListener('click', submitReport);
}

// Camera Functions
async function startCamera() {
    const video = $('camera-video');
    try {
        cameraStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'environment' }
        });
        video.srcObject = cameraStream;

        // Parallel fetch location
        if ("geolocation" in navigator) {
            navigator.geolocation.getCurrentPosition(
                (position) => {
                    capturedLocation = {
                        lat: position.coords.latitude,
                        lng: position.coords.longitude
                    };
                    $('location-status').innerHTML = '<i class="ph ph-check text-success"></i> GPS Location acquired';
                },
                (err) => {
                    $('location-status').innerHTML = '<i class="ph ph-warning text-warning"></i> Using fallback location (Bangalore)';
                    capturedLocation = { lat: 12.9716, lng: 77.5946 }; // Default BGLR
                }
            );
        } else {
            capturedLocation = { lat: 12.9716, lng: 77.5946 };
        }

    } catch (err) {
        console.error("Error accessing camera:", err);
        showToast("Camera access denied. Please allow permissions.", "error");
        // For demo fallback if no camera (desktop)
        setTimeout(() => {
            $('camera-overlay').innerHTML = `
                <button class="btn btn-primary" onclick="simulateCapture()">Simulate Capture (Demo)</button>
            `;
        }, 500);
    }
}

function stopCamera() {
    if (cameraStream) {
        cameraStream.getTracks().forEach(track => track.stop());
        cameraStream = null;
    }
}

function captureMedia() {
    const video = $('camera-video');
    const canvas = $('camera-canvas');

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d').drawImage(video, 0, 0);

    capturedImageDataUrl = canvas.toDataURL('image/jpeg');

    stopCamera();
    moveToAnalysis();
}

// Fallback for desktop testing without real camera
window.simulateCapture = function () {
    capturedImageDataUrl = 'https://images.unsplash.com/photo-1595278069441-2f29f80087a1?auto=format&fit=crop&q=80&w=600';
    capturedLocation = { lat: 12.9716, lng: 77.5946 };
    moveToAnalysis();
}

function moveToAnalysis() {
    $('step-1').style.display = 'none';
    $('step-2').style.display = 'block';
    $('step-1-icon').classList.add('completed');
    $('step-1-icon').classList.remove('active');
    $('step-2-icon').classList.add('active');

    const preview = $('preview-image');
    preview.src = capturedImageDataUrl;

    // Simulate reverse geocoding
    $('report-address').value = "MG Road Area";

    // Run AI Detection
    runWasteDetection(preview);
}

// AI Functions
async function runWasteDetection(imgElement) {
    const statusEl = $('ai-status');
    const resultsEl = $('ai-result-categories');

    if (!aiModel) {
        statusEl.innerHTML = '<span class="text-warning">Offline mode (Rule-based)</span>';
        resultsEl.innerHTML = '<span class="badge" style="background:rgba(255,255,255,0.1)">Mixed Waste</span>';
        window.detectedWasteType = ['Mixed'];
        return;
    }

    try {
        // We use MobileNet. In a real scenario, this would be a custom trained model for Indian waste.
        // For demo, we interpret MobileNet results.
        const predictions = await aiModel.classify(imgElement);

        // Heuristic mapping for demo
        let wasteTypeStr = "Mixed Waste";
        let confidence = predictions.length > 0 ? predictions[0].probability * 100 : 85;

        const text = predictions.map(p => p.className.toLowerCase()).join(" ");
        if (text.includes('bottle') || text.includes('plastic')) wasteTypeStr = "Plastic waste";
        else if (text.includes('paper') || text.includes('carton')) wasteTypeStr = "Paper/Cardboard";
        else if (text.includes('food') || text.includes('fruit')) wasteTypeStr = "Organic waste";

        window.detectedWasteType = [wasteTypeStr]; // Save for submission

        statusEl.innerHTML = '<span class="text-success"><i class="ph ph-check"></i> Analysis Complete</span>';
        resultsEl.innerHTML = `
            <div class="flex justify-between">
                <span class="fw-500">${wasteTypeStr}</span>
                <span>${~~confidence}% Match</span>
            </div>
            <div class="confidence-bar"><div class="confidence-fill" style="width: ${~~confidence}%"></div></div>
        `;
    } catch (err) {
        statusEl.innerHTML = '<span class="text-warning">Analysis failed.</span>';
        window.detectedWasteType = ['Unclassified'];
    }
}

// Map Functions
function initPickerMap() {
    if (!capturedLocation) return;

    map = L.map('picker-map').setView([capturedLocation.lat, capturedLocation.lng], 16);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        attribution: '&copy; OpenStreetMap'
    }).addTo(map);

    const marker = L.marker([capturedLocation.lat, capturedLocation.lng], { draggable: true }).addTo(map);

    marker.on('dragend', function (event) {
        const position = marker.getLatLng();
        capturedLocation.lat = position.lat;
        capturedLocation.lng = position.lng;
    });

    // Fix leaflet grey tile issue on modal render
    setTimeout(() => { map.invalidateSize(); }, 200);
}

function submitReport() {
    const btn = $('btn-submit-report');
    btn.innerHTML = '<i class="ph ph-spinner spin"></i> Submitting...';
    btn.disabled = true;

    const user = db.getCurrentUser();

    const data = {
        userId: user.id,
        address: $('report-address').value,
        location: { ...capturedLocation, address: $('report-address').value },
        description: $('report-desc').value,
        priority: $('report-priority').value,
        wasteTypes: window.detectedWasteType || ['Mixed'],
        imageUrl: capturedImageDataUrl
    };

    setTimeout(() => {
        db.addComplaint(data);
        showToast("Report submitted successfully!", "success");
        updateNotifications(user);

        // Go back to dashboard
        document.querySelector('[data-page=user-dashboard]').click();
    }, 200);
}


// ============================================================================
// VIEW: MY COMPLAINTS (USER)
// ============================================================================
function renderMyComplaints(container, user) {
    const complaints = db.getComplaints({ userId: user.id });

    const listHtml = complaints.map(c => `
        <div class="card mb-3" id="comp-${c.id}">
            <div class="flex flex-column gap-3">
                <div class="flex justify-between align-center">
                    <div class="fw-600">${c.location.address}</div>
                    ${getStatusBadge(c.status)}
                </div>
                
                <div class="flex gap-3">
                    <img src="${c.imageUrl}" style="width:80px; height:80px; border-radius:8px; object-fit:cover;">
                    <div class="flex-1">
                        <div class="text-sm text-muted mb-1"><i class="ph ph-calendar"></i> ${new Date(c.timestamp).toLocaleString()}</div>
                        <div class="text-sm mb-2"><span class="badge" style="background:rgba(255,255,255,0.1)">${c.wasteTypes.join(', ')}</span></div>
                        <p class="text-sm m-0">${c.description || 'No description provided.'}</p>
                    </div>
                </div>

                ${c.status === 'completed' && !c.feedback ? `
                    <div class="mt-3 p-3 bg-glass border-top" style="border-radius:8px">
                        <p class="text-sm fw-500 mb-2">How was the cleanup?</p>
                        <div class="flex gap-2 mb-2 rating-stars" data-id="${c.id}">
                            <i class="ph ph-star text-muted" data-val="1" style="cursor:pointer; font-size:1.5rem"></i>
                            <i class="ph ph-star text-muted" data-val="2" style="cursor:pointer; font-size:1.5rem"></i>
                            <i class="ph ph-star text-muted" data-val="3" style="cursor:pointer; font-size:1.5rem"></i>
                            <i class="ph ph-star text-muted" data-val="4" style="cursor:pointer; font-size:1.5rem"></i>
                            <i class="ph ph-star text-muted" data-val="5" style="cursor:pointer; font-size:1.5rem"></i>
                        </div>
                        <div class="flex gap-2">
                             <input type="text" id="fb-${c.id}" class="input-wrapper input-sm flex-1" style="background:rgba(0,0,0,0.2); border:1px solid var(--border-color); padding:0.5rem; color:white;" placeholder="Add a comment...">
                             <button class="btn btn-primary btn-sm" onclick="submitFeedback('${c.id}')">Submit</button>
                        </div>
                    </div>
                ` : ''}
                
                ${c.feedback ? `
                    <div class="mt-2 text-sm text-success flex align-center gap-1">
                        <i class="ph-fill ph-star"></i> Rated ${c.feedback.rating}/5
                    </div>
                ` : ''}
            </div>
        </div>
    `).join('') || '<div class="card text-center"><p class="text-muted">You have not submitted any reports yet.</p></div>';

    container.innerHTML = `
        <div class="flex justify-between align-center mb-4">
            <h2 class="m-0">Issue Tracker</h2>
        </div>
        <div style="max-width: 800px; margin: 0 auto;">
            ${listHtml}
        </div>
    `;

    // Star rating interaction
    container.querySelectorAll('.rating-stars i').forEach(star => {
        star.addEventListener('click', (e) => {
            const container = e.target.parentElement;
            const val = parseInt(e.target.dataset.val);
            container.dataset.rating = val;

            // update visual
            Array.from(container.children).forEach((s, idx) => {
                if (idx < val) s.classList.replace('ph', 'ph-fill');
                else s.classList.replace('ph-fill', 'ph');
                s.style.color = idx < val ? 'var(--accent-warning)' : 'var(--text-muted)';
            });
        });
    });
}

window.submitFeedback = function (id) {
    const row = document.querySelector(`.rating-stars[data-id="${id}"]`);
    const rating = parseInt(row.dataset.rating) || 5;
    const comment = $(`fb-${id}`).value;

    db.addFeedback(id, { rating, comment });
    showToast("Feedback submitted. Thank you!", "success");

    // Refresh page
    document.querySelector('[data-page=my-complaints]').click();
}


// ============================================================================
// VIEW: MUNICIPALITY DASHBOARD
// ============================================================================
function renderMuniDashboard(container, user) {
    // Get complaints assigned to this muni
    let complaints = db.getComplaints({ municipalityId: user.id });

    const active = complaints.filter(c => ['assigned', 'progress'].includes(c.status));
    const completed = complaints.filter(c => c.status === 'completed');

    const tableRows = active.map(c => `
        <tr>
            <td class="p-3"><img src="${c.imageUrl}" style="width:40px;height:40px;border-radius:4px;object-fit:cover"></td>
            <td class="p-3">
                <div class="fw-500">${c.location.address}</div>
                <div class="text-xs text-muted">${c.description || '-'}</div>
            </td>
            <td class="p-3">${getPriorityBadge(c.priority)}</td>
            <td class="p-3">${getStatusBadge(c.status)}</td>
            <td class="p-3">
                ${c.status === 'assigned' ?
            `<button class="btn btn-primary btn-sm" onclick="updateStatus('${c.id}', 'progress')">Accept</button>` :
            `<button class="btn btn-success btn-sm" style="background:var(--accent-primary);color:white;border:none;padding:0.5rem 1rem;border-radius:4px;cursor:pointer;" onclick="updateStatus('${c.id}', 'completed')">Mark Done</button>`
        }
            </td>
        </tr>
    `).join('') || '<tr><td colspan="5" class="text-center p-4 text-muted">No active tasks</td></tr>';

    container.innerHTML = `
        <div class="dashboard-grid mb-4">
            <div class="card stat-card border-left border-primary" style="border-left:4px solid var(--accent-primary)">
                <div>
                    <h3 class="m-0">${active.length}</h3>
                    <p class="text-sm text-muted m-0">Active Tasks</p>
                </div>
            </div>
            <div class="card stat-card" style="border-left:4px solid var(--accent-secondary)">
                <div>
                    <h3 class="m-0">${completed.length}</h3>
                    <p class="text-sm text-muted m-0">Tasks Completed</p>
                </div>
            </div>
        </div>

        <div class="card">
            <h3 class="mb-3">Action Queue</h3>
            <div style="overflow-x:auto;">
                <table class="w-100" style="border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color)">
                            <th class="p-3 text-secondary fw-500">Image</th>
                            <th class="p-3 text-secondary fw-500">Location Details</th>
                            <th class="p-3 text-secondary fw-500">Priority</th>
                            <th class="p-3 text-secondary fw-500">Status</th>
                            <th class="p-3 text-secondary fw-500">Action</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRows}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

window.updateStatus = function (id, status) {
    db.updateComplaintStatus(id, status);
    showToast(`Task status updated to ${status}`, 'success');
    updateNotifications(db.getCurrentUser());
    document.querySelector('.nav-link.active').click(); // Refresh view
}


// ============================================================================
// VIEW: ADMIN DASHBOARD
// ============================================================================
function renderAdminDashboard(container) {
    const analytics = db.getAnalytics();

    // Setup container HTML
    container.innerHTML = `
        <div class="dashboard-grid mb-4">
            <div class="card flex align-center gap-3">
                <div class="p-3 rounded" style="background:rgba(255,255,255,0.05);border-radius:8px"><i class="ph ph-files text-primary" style="font-size:1.5rem;color:var(--text-primary)"></i></div>
                <div><h2 class="m-0">${analytics.total}</h2><p class="text-muted text-sm m-0">Total Reports</p></div>
            </div>
            <div class="card flex align-center gap-3">
                <div class="p-3 rounded" style="background:rgba(245,158,11,0.1);border-radius:8px"><i class="ph ph-hourglass text-warning" style="font-size:1.5rem;color:var(--accent-warning)"></i></div>
                <div><h2 class="m-0">${analytics.pending}</h2><p class="text-muted text-sm m-0">Pending Assignment</p></div>
            </div>
            <div class="card flex align-center gap-3">
                <div class="p-3 rounded" style="background:rgba(16,185,129,0.1);border-radius:8px"><i class="ph ph-check text-success" style="font-size:1.5rem;color:var(--accent-primary)"></i></div>
                <div><h2 class="m-0">${analytics.completed}</h2><p class="text-muted text-sm m-0">Issues Resolved</p></div>
            </div>
        </div>

        <div class="dashboard-grid">
            <div class="card">
                <h3 class="mb-3">Waste Types Distribution</h3>
                <canvas id="chart-waste-types" height="200"></canvas>
            </div>
            <div class="card">
                <h3 class="mb-3">Resolution Flow</h3>
                <canvas id="chart-flow" height="200"></canvas>
            </div>
        </div>
    `;

    // Initialize Charts (Delaying slightly to ensure canvas is in DOM)
    setTimeout(() => {
        // Prepare Data
        const typeLabels = Object.keys(analytics.byType);
        const typeData = Object.values(analytics.byType);

        Chart.defaults.color = '#94a3b8';
        Chart.defaults.borderColor = 'rgba(255,255,255,0.05)';

        // Doughnut Chart
        new Chart($('chart-waste-types'), {
            type: 'doughnut',
            data: {
                labels: typeLabels.length ? typeLabels : ['No Data'],
                datasets: [{
                    data: typeData.length ? typeData : [1],
                    backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#ef4444', '#8b5cf6'],
                    borderWidth: 0
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { position: 'right' } },
                cutout: '70%'
            }
        });

        // Bar Chart
        new Chart($('chart-flow'), {
            type: 'bar',
            data: {
                labels: ['Pending', 'In Progress', 'Completed'],
                datasets: [{
                    label: 'Number of Reports',
                    data: [analytics.pending, analytics.progress, analytics.completed],
                    backgroundColor: ['#f59e0b', '#3b82f6', '#10b981'],
                    borderRadius: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } },
                scales: { y: { beginAtZero: true, ticks: { precision: 0 } } }
            }
        });
    }, 100);
}


function renderAdminComplaints(container) {
    const complaints = db.getComplaints();

    const tableRows = complaints.map(c => `
        <tr>
            <td class="p-3 text-sm">${c.id}</td>
            <td class="p-3 text-sm">${new Date(c.timestamp).toLocaleDateString()}</td>
            <td class="p-3 fw-500 text-sm">${c.location.address}</td>
            <td class="p-3 text-sm">${c.wasteTypes.join(', ')}</td>
            <td class="p-3">${getStatusBadge(c.status)}</td>
        </tr>
    `).join('');

    container.innerHTML = `
        <div class="card full-height flex-column">
             <div class="flex justify-between mb-3 align-center">
                <h3 class="m-0">Global Records</h3>
                <button class="btn btn-secondary btn-sm"><i class="ph ph-download"></i> Export CSV</button>
             </div>
             <div style="overflow-x:auto;">
                <table class="w-100" style="border-collapse: collapse; text-align: left;">
                    <thead>
                        <tr style="border-bottom: 1px solid var(--border-color)">
                            <th class="p-3 text-secondary fw-500 text-sm">ID</th>
                            <th class="p-3 text-secondary fw-500 text-sm">Date</th>
                            <th class="p-3 text-secondary fw-500 text-sm">Location</th>
                            <th class="p-3 text-secondary fw-500 text-sm">Classification</th>
                            <th class="p-3 text-secondary fw-500 text-sm">System Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${tableRows}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

// ============================================================================
// SYSTEM MAPS (Combined Live Map for User/Admin, Zone Map for Muni)
// ============================================================================

function setupMapBase(container, userRegion = null) {
    container.innerHTML = `
        <div class="card p-0" style="overflow:hidden; height:100%; border-radius:12px;">
            <div id="big-map" style="width:100%; height:calc(100vh - 120px)"></div>
        </div>
    `;

    // Give DOM time to insert container before mounting Leaflet
    setTimeout(() => {
        const defaultCenter = userRegion || [12.9716, 77.5946];
        map = L.map('big-map').setView(defaultCenter, 12);

        // Use CartoDB Dark Matter map for dark theme aesthetics
        L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
            attribution: '&copy; CartoDB',
            maxZoom: 19
        }).addTo(map);

        addMapMarkers();
    }, 200);
}

function renderLiveMap(container, user) {
    setupMapBase(container);
}

function renderMuniMap(container, user) {
    setupMapBase(container, [12.9716, 77.5946]); // Real app would use Muni Zone Center

    // Add zone circle (Demo)
    setTimeout(() => {
        const data = db.get();
        const muni = data.users.find(u => u.id === user.id);
        if (muni && muni.zoneId) {
            const zone = data.zones.find(z => z.id === muni.zoneId);
            if (zone) {
                L.circle([zone.center.lat, zone.center.lng], {
                    color: '#10b981',
                    fillColor: '#10b981',
                    fillOpacity: 0.1,
                    radius: zone.radius
                }).addTo(map);
            }
        }
    }, 300);
}

function addMapMarkers() {
    const user = db.getCurrentUser();

    // Filter data based on role
    let complaints = [];
    if (user.role === 'admin' || user.role === 'user') {
        complaints = db.getComplaints(); // All on public map
    } else {
        complaints = db.getComplaints({ municipalityId: user.id });
    }

    // Custom Icons based on status
    const getIcon = (status) => {
        let color = '#f59e0b'; // pending
        if (status === 'assigned') color = '#3b82f6';
        if (status === 'progress') color = '#8b5cf6';
        if (status === 'completed') color = '#10b981';

        return L.divIcon({
            className: 'custom-pin',
            html: `<div style="background-color:${color}; width:20px; height:20px; border-radius:50%; border:3px solid white; box-shadow:0 0 10px rgba(0,0,0,0.5)"></div>`,
            iconSize: [20, 20],
            iconAnchor: [10, 10]
        });
    };

    complaints.forEach(c => {
        if (!c.location) return;

        const popupContent = `
            <div style="min-width:200px">
                <img src="${c.imageUrl}" style="width:100%; height:120px; object-fit:cover; border-radius:4px; margin-bottom:8px">
                <div style="font-weight:bold; margin-bottom:4px">${c.location.address}</div>
                <div style="margin-bottom:8px">${getStatusBadge(c.status)}</div>
                <div style="font-size:12px; color:#888">${c.wasteTypes.join(', ')}</div>
            </div>
        `;

        L.marker([c.location.lat, c.location.lng], { icon: getIcon(c.status) })
            .bindPopup(popupContent)
            .addTo(map);
    });
}

// Boot up
document.addEventListener('DOMContentLoaded', initApp);
