/**
 * Simulated Backend & Data Layer
 * Handles localStorage persistence and mock data for the SachaClean demo
 */

const STORAGE_KEY = 'sachaclean_data_v1';

// Initial Seed Data
const defaultData = {
    users: [
        { id: 'u1', name: 'Citizen Demo', email: 'user@demo.com', role: 'user', password: 'demo123', avatar: 'C' },
        { id: 'm1', name: 'Central Bangalore Municipality', email: 'muni@demo.com', role: 'municipality', password: 'demo123', avatar: 'M', zoneId: 'z1' },
        { id: 'a1', name: 'System Admin', email: 'admin@demo.com', role: 'admin', password: 'demo123', avatar: 'A' }
    ],
    
    // Municipality Zones (using Bangalore coordinates for demo)
    zones: [
        { 
            id: 'z1', name: 'Central Zone', 
            center: { lat: 12.9716, lng: 77.5946 }, // MG Road area
            radius: 5000 // meters
        },
        { 
            id: 'z2', name: 'South Zone', 
            center: { lat: 12.9250, lng: 77.5938 }, // Jayanagar area
            radius: 4000 
        },
        { 
            id: 'z3', name: 'North Zone', 
            center: { lat: 13.0285, lng: 77.5896 }, // Hebbal area
            radius: 6000 
        }
    ],

    complaints: [
        {
            id: 'c1',
            userId: 'u1',
            municipalityId: 'm1',
            status: 'completed', // pending, assigned, progress, completed
            priority: 'normal',
            wasteTypes: ['Plastic', 'Paper'],
            location: { lat: 12.9750, lng: 77.5900, address: 'Cubbon Park Entrance' },
            timestamp: new Date(Date.now() - 86400000 * 3).toISOString(), // 3 days ago
            description: 'Litter near the main gate',
            imageUrl: 'https://images.unsplash.com/photo-1611284446314-60a58ac0deb9?auto=format&fit=crop&q=80&w=400',
            feedback: { rating: 5, comment: 'Cleaned up quickly, thanks!' }
        },
        {
            id: 'c2',
            userId: 'u1',
            municipalityId: 'm1',
            status: 'progress',
            priority: 'high',
            wasteTypes: ['Organic', 'Mixed'],
            location: { lat: 12.9690, lng: 77.6000, address: 'Brigade Road Junction' },
            timestamp: new Date(Date.now() - 86400000 * 1).toISOString(), // 1 day ago
            description: 'Overflowing dustbin causing foul smell',
            imageUrl: 'https://images.unsplash.com/photo-1532996122724-e3c354a0b15b?auto=format&fit=crop&q=80&w=400',
            feedback: null
        },
        {
            id: 'c3',
            userId: 'u1',
            municipalityId: 'm2', // South Zone (simulated auto-assignment)
            status: 'pending',
            priority: 'urgent',
            wasteTypes: ['Construction Debris'],
            location: { lat: 12.9300, lng: 77.5900, address: 'South End Circle' },
            timestamp: new Date().toISOString(), // today
            description: 'Debris dumped on the footpath blocking pedestrians',
            imageUrl: 'https://images.unsplash.com/photo-1528323273322-d81458248d40?auto=format&fit=crop&q=80&w=400',
            feedback: null
        }
    ],

    settings: {
        autoAssign: true
    }
};

// --- Data Service Methods ---

const db = {
    // Init Database
    init: () => {
        if (!localStorage.getItem(STORAGE_KEY)) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultData));
            console.log('Database seeded with default data.');
        }
        return JSON.parse(localStorage.getItem(STORAGE_KEY));
    },

    save: (data) => {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    },

    get: () => {
        return JSON.parse(localStorage.getItem(STORAGE_KEY));
    },

    // --- Authentication ---
    login: (email, password) => {
        const data = db.get();
        const user = data.users.find(u => u.email === email && u.password === password);
        if (user) {
            // Don't store password in active session variable
            const { password, ...safeUser } = user;
            sessionStorage.setItem('sachaclean_user', JSON.stringify(safeUser));
            return safeUser;
        }
        return null;
    },

    logout: () => {
        sessionStorage.removeItem('sachaclean_user');
    },

    getCurrentUser: () => {
        const user = sessionStorage.getItem('sachaclean_user');
        return user ? JSON.parse(user) : null;
    },

    // --- Complaints ---
    getComplaints: (filter = {}) => {
        const data = db.get();
        let results = data.complaints;

        if (filter.userId) results = results.filter(c => c.userId === filter.userId);
        if (filter.municipalityId) results = results.filter(c => c.municipalityId === filter.municipalityId);
        if (filter.status) results = results.filter(c => c.status === filter.status);

        // Sort newest first
        return results.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    },
    
    getComplaintById: (id) => {
        const data = db.get();
        return data.complaints.find(c => c.id === id);
    },

    addComplaint: (complaintData) => {
        const data = db.get();
        const newComplaint = {
            id: 'c' + Date.now(),
            ...complaintData,
            timestamp: new Date().toISOString()
        };
        
        // Auto-assign logic
        if (data.settings.autoAssign && newComplaint.location) {
            newComplaint.municipalityId = db.findNearestMunicipality(newComplaint.location.lat, newComplaint.location.lng);
            newComplaint.status = newComplaint.municipalityId ? 'assigned' : 'pending';
        } else {
            newComplaint.status = 'pending';
        }

        data.complaints.push(newComplaint);
        db.save(data);
        return newComplaint;
    },

    updateComplaintStatus: (id, newStatus) => {
        const data = db.get();
        const index = data.complaints.findIndex(c => c.id === id);
        if (index !== -1) {
            data.complaints[index].status = newStatus;
            db.save(data);
            return data.complaints[index];
        }
        return null;
    },

    addFeedback: (id, feedback) => {
         const data = db.get();
         const index = data.complaints.findIndex(c => c.id === id);
         if (index !== -1) {
             data.complaints[index].feedback = feedback;
             db.save(data);
             return true;
         }
         return false;
    },

    // --- Geolocation Utils ---
    
    // Haversine formula to calculate distance between two lat/lng coordinates
    calculateDistance: (lat1, lon1, lat2, lon2) => {
        const R = 6371; // Radius of the earth in km
        const dLat = (lat2 - lat1) * Math.PI / 180;
        const dLon = (lon2 - lon1) * Math.PI / 180;
        const a = 
            Math.sin(dLat/2) * Math.sin(dLat/2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * 
            Math.sin(dLon/2) * Math.sin(dLon/2); 
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a)); 
        const d = R * c; // Distance in km
        return d;
    },

    findNearestMunicipality: (lat, lng) => {
        const data = db.get();
        let nearestId = null;
        let minDistance = Infinity;

        // Find nearest zone
        data.zones.forEach(zone => {
            const distance = db.calculateDistance(lat, lng, zone.center.lat, zone.center.lng);
            if (distance < minDistance) {
                minDistance = distance;
                nearestId = zone.id;
            }
        });

        // Map zone to a municipality user
        if (nearestId) {
            const muni = data.users.find(u => u.role === 'municipality' && u.zoneId === nearestId);
            return muni ? muni.id : 'm1'; // Fallback to primary muni
        }
        return 'm1';
    },

    // --- Analytics ---
    getAnalytics: () => {
        const data = db.get();
        const complaints = data.complaints;
        
        return {
            total: complaints.length,
            pending: complaints.filter(c => c.status === 'pending' || c.status === 'assigned').length,
            progress: complaints.filter(c => c.status === 'progress').length,
            completed: complaints.filter(c => c.status === 'completed').length,
            byType: complaints.reduce((acc, c) => {
                c.wasteTypes.forEach(t => {
                    acc[t] = (acc[t] || 0) + 1;
                });
                return acc;
            }, {})
        };
    }
};

// Initialize DB on script load
db.init();
