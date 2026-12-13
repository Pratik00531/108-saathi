/**
 * APPROXIMATE area & city centroids for 108 Saathi's All-India map.
 * These are rough neighbourhood/city centres, NOT street addresses.
 * They are used only to draw an "area" circle and position the map instantly offline.
 * 108 Saathi never turns them into an exact pin on its own: an exact pin
 * exists only after the dispatcher confirms it.
 */
export interface AreaGeo {
  lat: number;
  lng: number;
  radiusKm: number;
  parentCity?: string;
  state?: string;
}

export const AREA_GEO: Record<string, AreaGeo> = {
  // ---------------- Ahmedabad wards, landmarks & hospitals ----------------
  Naroda: { lat: 23.07, lng: 72.656, radiusKm: 1.6, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Naranpura: { lat: 23.059, lng: 72.556, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Nikol: { lat: 23.044, lng: 72.669, radiusKm: 1.3, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Bapunagar: { lat: 23.038, lng: 72.628, radiusKm: 1.0, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Odhav: { lat: 23.025, lng: 72.665, radiusKm: 1.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Vastral: { lat: 23.0, lng: 72.662, radiusKm: 1.3, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Maninagar: { lat: 22.996, lng: 72.602, radiusKm: 1.2, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Isanpur: { lat: 22.979, lng: 72.599, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Iscon: { lat: 23.025, lng: 72.507, radiusKm: 0.9, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Khanpur: { lat: 23.035, lng: 72.576, radiusKm: 0.7, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Vatva: { lat: 22.955, lng: 72.623, radiusKm: 1.6, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Satellite: { lat: 23.027, lng: 72.517, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Bopal: { lat: 23.033, lng: 72.465, radiusKm: 1.5, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Gota: { lat: 23.1, lng: 72.54, radiusKm: 1.3, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Chandkheda: { lat: 23.11, lng: 72.585, radiusKm: 1.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Sabarmati: { lat: 23.085, lng: 72.587, radiusKm: 1.2, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Ranip: { lat: 23.08, lng: 72.572, radiusKm: 1.0, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Vastrapur: { lat: 23.039, lng: 72.529, radiusKm: 0.9, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Navrangpura: { lat: 23.037, lng: 72.56, radiusKm: 1.0, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Paldi: { lat: 23.011, lng: 72.56, radiusKm: 1.0, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Juhapura: { lat: 22.997, lng: 72.518, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Sarkhej: { lat: 22.99, lng: 72.501, radiusKm: 1.3, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Thaltej: { lat: 23.05, lng: 72.5, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Ghatlodia: { lat: 23.07, lng: 72.54, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Kalupur: { lat: 23.03, lng: 72.597, radiusKm: 0.7, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Dariyapur: { lat: 23.039, lng: 72.59, radiusKm: 0.7, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Asarwa: { lat: 23.048, lng: 72.604, radiusKm: 0.9, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Vasna: { lat: 23.0, lng: 72.55, radiusKm: 1.1, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Memnagar: { lat: 23.05, lng: 72.535, radiusKm: 0.9, parentCity: 'Ahmedabad', state: 'Gujarat' },
  Bhadaj: { lat: 23.108, lng: 72.497, radiusKm: 1.2, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'SP Ring Road': { lat: 23.03, lng: 72.485, radiusKm: 3.0, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'Civil Hospital Asarwa': { lat: 23.052, lng: 72.603, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'SVP Hospital': { lat: 23.021, lng: 72.573, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'LG Hospital': { lat: 22.998, lng: 72.606, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'VS Hospital': { lat: 23.023, lng: 72.57, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'Shardaben Hospital': { lat: 23.033, lng: 72.617, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'UN Mehta Hospital': { lat: 23.054, lng: 72.604, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'Zydus Hospital': { lat: 23.058, lng: 72.512, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'Apollo Hospital': { lat: 23.111, lng: 72.633, radiusKm: 0.5, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'Sterling Hospital': { lat: 23.05, lng: 72.531, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'GMERS Sola': { lat: 23.075, lng: 72.515, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },
  'SAL Hospital': { lat: 23.046, lng: 72.518, radiusKm: 0.4, parentCity: 'Ahmedabad', state: 'Gujarat' },

  // ---------------- Gujarat cities, towns & suburbs ----------------
  Ahmedabad: { lat: 23.0225, lng: 72.5714, radiusKm: 8.0, state: 'Gujarat' },
  Gandhinagar: { lat: 23.2156, lng: 72.6369, radiusKm: 5.5, state: 'Gujarat' },
  Surat: { lat: 21.1702, lng: 72.8311, radiusKm: 7.5, state: 'Gujarat' },
  Katargam: { lat: 21.2266, lng: 72.8312, radiusKm: 1.6, parentCity: 'Surat', state: 'Gujarat' },
  Varachha: { lat: 21.2133, lng: 72.8594, radiusKm: 1.6, parentCity: 'Surat', state: 'Gujarat' },
  Vadodara: { lat: 22.3072, lng: 73.1812, radiusKm: 6.5, state: 'Gujarat' },
  Rajkot: { lat: 22.3039, lng: 70.8022, radiusKm: 6.0, state: 'Gujarat' },
  Bhavnagar: { lat: 21.7645, lng: 72.1519, radiusKm: 5.0, state: 'Gujarat' },
  Jamnagar: { lat: 22.4707, lng: 70.0577, radiusKm: 5.0, state: 'Gujarat' },
  Anand: { lat: 22.5645, lng: 72.9289, radiusKm: 4.0, state: 'Gujarat' },
  Nadiad: { lat: 22.6916, lng: 72.8634, radiusKm: 3.5, state: 'Gujarat' },
  Sanand: { lat: 22.9923, lng: 72.3818, radiusKm: 3.5, state: 'Gujarat' },
  Kalol: { lat: 23.2468, lng: 72.4959, radiusKm: 3.0, state: 'Gujarat' },
  Bavla: { lat: 22.8286, lng: 72.3646, radiusKm: 2.5, state: 'Gujarat' },
  Dholka: { lat: 22.7254, lng: 72.4418, radiusKm: 2.5, state: 'Gujarat' },
  Viramgam: { lat: 23.1235, lng: 72.0543, radiusKm: 2.5, state: 'Gujarat' },
  Dehgam: { lat: 23.165, lng: 72.815, radiusKm: 2.5, state: 'Gujarat' },
  Kadi: { lat: 23.2989, lng: 72.3335, radiusKm: 2.5, state: 'Gujarat' },
  Mehsana: { lat: 23.588, lng: 72.3693, radiusKm: 4.0, state: 'Gujarat' },
  Bharuch: { lat: 21.7051, lng: 72.9959, radiusKm: 4.0, state: 'Gujarat' },
  Junagadh: { lat: 21.5222, lng: 70.4579, radiusKm: 4.0, state: 'Gujarat' },
  Vapi: { lat: 20.3893, lng: 72.9106, radiusKm: 3.5, state: 'Gujarat' },
  Navsari: { lat: 20.9467, lng: 72.952, radiusKm: 3.5, state: 'Gujarat' },
  Morbi: { lat: 22.8173, lng: 70.8377, radiusKm: 3.5, state: 'Gujarat' },
  Bhuj: { lat: 23.242, lng: 69.6669, radiusKm: 4.0, state: 'Gujarat' },

  // ---------------- Major Indian Metros & Cities (Pan-India) ----------------
  Bengaluru: { lat: 12.9716, lng: 77.5946, radiusKm: 11.0, state: 'Karnataka' },
  Mumbai: { lat: 19.076, lng: 72.8777, radiusKm: 11.0, state: 'Maharashtra' },
  Delhi: { lat: 28.6139, lng: 77.209, radiusKm: 12.0, state: 'Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, radiusKm: 10.0, state: 'Telangana' },
  Secunderabad: { lat: 17.4399, lng: 78.4983, radiusKm: 4.5, parentCity: 'Hyderabad', state: 'Telangana' },
  Pune: { lat: 18.5204, lng: 73.8567, radiusKm: 9.0, state: 'Maharashtra' },
  Chennai: { lat: 13.0827, lng: 80.2707, radiusKm: 10.0, state: 'Tamil Nadu' },
  Kolkata: { lat: 22.5726, lng: 88.3639, radiusKm: 9.5, state: 'West Bengal' },
  Jaipur: { lat: 26.9124, lng: 75.7873, radiusKm: 8.0, state: 'Rajasthan' },
  Jodhpur: { lat: 26.2389, lng: 73.0243, radiusKm: 6.0, state: 'Rajasthan' },
  Udaipur: { lat: 24.5854, lng: 73.7125, radiusKm: 5.5, state: 'Rajasthan' },
  Lucknow: { lat: 26.8467, lng: 80.9462, radiusKm: 8.0, state: 'Uttar Pradesh' },
  Kanpur: { lat: 26.4499, lng: 80.3319, radiusKm: 7.0, state: 'Uttar Pradesh' },
  Varanasi: { lat: 25.3176, lng: 82.9739, radiusKm: 6.0, state: 'Uttar Pradesh' },
  Noida: { lat: 28.5355, lng: 77.391, radiusKm: 6.5, state: 'Uttar Pradesh' },
  Gurugram: { lat: 28.4595, lng: 77.0266, radiusKm: 6.5, state: 'Haryana' },
  Ghaziabad: { lat: 28.6692, lng: 77.4538, radiusKm: 6.0, state: 'Uttar Pradesh' },
  Faridabad: { lat: 28.4089, lng: 77.3178, radiusKm: 6.0, state: 'Haryana' },
  Chandigarh: { lat: 30.7333, lng: 76.7794, radiusKm: 5.5, state: 'Chandigarh' },
  Ludhiana: { lat: 30.901, lng: 75.8573, radiusKm: 6.0, state: 'Punjab' },
  Amritsar: { lat: 31.634, lng: 74.8723, radiusKm: 6.0, state: 'Punjab' },
  Indore: { lat: 22.7196, lng: 75.8577, radiusKm: 7.0, state: 'Madhya Pradesh' },
  Bhopal: { lat: 23.2599, lng: 77.4126, radiusKm: 7.0, state: 'Madhya Pradesh' },
  Nagpur: { lat: 21.1458, lng: 79.0882, radiusKm: 7.0, state: 'Maharashtra' },
  Nashik: { lat: 19.9975, lng: 73.7898, radiusKm: 6.0, state: 'Maharashtra' },
  Thane: { lat: 19.2183, lng: 72.9781, radiusKm: 5.5, parentCity: 'Mumbai', state: 'Maharashtra' },
  'Navi Mumbai': { lat: 19.033, lng: 73.0297, radiusKm: 6.0, parentCity: 'Mumbai', state: 'Maharashtra' },
  Patna: { lat: 25.5941, lng: 85.1376, radiusKm: 6.5, state: 'Bihar' },
  Ranchi: { lat: 23.3441, lng: 85.3096, radiusKm: 6.0, state: 'Jharkhand' },
  Bhubaneswar: { lat: 20.2961, lng: 85.8245, radiusKm: 6.0, state: 'Odisha' },
  Guwahati: { lat: 26.1445, lng: 91.7362, radiusKm: 6.5, state: 'Assam' },
  Kochi: { lat: 9.9312, lng: 76.2673, radiusKm: 6.5, state: 'Kerala' },
  Thiruvananthapuram: { lat: 8.5241, lng: 76.9366, radiusKm: 6.0, state: 'Kerala' },
  Kozhikode: { lat: 11.2588, lng: 75.7804, radiusKm: 5.5, state: 'Kerala' },
  Coimbatore: { lat: 11.0168, lng: 76.9558, radiusKm: 6.5, state: 'Tamil Nadu' },
  Madurai: { lat: 9.9252, lng: 78.1198, radiusKm: 5.5, state: 'Tamil Nadu' },
  Mysuru: { lat: 12.2958, lng: 76.6394, radiusKm: 5.5, state: 'Karnataka' },
  Mangaluru: { lat: 12.9141, lng: 74.856, radiusKm: 5.5, state: 'Karnataka' },
  Visakhapatnam: { lat: 17.6868, lng: 83.2185, radiusKm: 7.0, state: 'Andhra Pradesh' },
  Vijayawada: { lat: 16.5062, lng: 80.648, radiusKm: 5.5, state: 'Andhra Pradesh' },
  Tirupati: { lat: 13.6288, lng: 79.4192, radiusKm: 4.5, state: 'Andhra Pradesh' },
  Goa: { lat: 15.4909, lng: 73.8278, radiusKm: 8.0, state: 'Goa' },
  Dehradun: { lat: 30.3165, lng: 78.0322, radiusKm: 5.5, state: 'Uttarakhand' },
  Raipur: { lat: 21.2514, lng: 81.6296, radiusKm: 6.0, state: 'Chhattisgarh' },
  Agra: { lat: 27.1767, lng: 78.0081, radiusKm: 6.0, state: 'Uttar Pradesh' },
  Meerut: { lat: 28.9845, lng: 77.7064, radiusKm: 5.5, state: 'Uttar Pradesh' },
  Prayagraj: { lat: 25.4358, lng: 81.8463, radiusKm: 6.0, state: 'Uttar Pradesh' },
  Srinagar: { lat: 34.0837, lng: 74.7973, radiusKm: 6.0, state: 'Jammu & Kashmir' },
  Jammu: { lat: 32.7266, lng: 74.857, radiusKm: 5.5, state: 'Jammu & Kashmir' },
  Shimla: { lat: 31.1048, lng: 77.1734, radiusKm: 4.0, state: 'Himachal Pradesh' },
  Siliguri: { lat: 26.7271, lng: 88.3953, radiusKm: 5.0, state: 'West Bengal' },
  Gangtok: { lat: 27.3314, lng: 88.6138, radiusKm: 4.0, state: 'Sikkim' },
  Shillong: { lat: 25.5788, lng: 91.8933, radiusKm: 4.5, state: 'Meghalaya' },
  Imphal: { lat: 24.817, lng: 93.9368, radiusKm: 4.5, state: 'Manipur' },
  Agartala: { lat: 23.8315, lng: 91.2868, radiusKm: 4.5, state: 'Tripura' },
  Puducherry: { lat: 11.9416, lng: 79.8083, radiusKm: 4.5, state: 'Puducherry' },
  Hubballi: { lat: 15.3647, lng: 75.124, radiusKm: 5.0, state: 'Karnataka' },
  Salem: { lat: 11.6643, lng: 78.146, radiusKm: 5.0, state: 'Tamil Nadu' },
  Warangal: { lat: 17.9689, lng: 79.5941, radiusKm: 5.0, state: 'Telangana' },
  Kota: { lat: 25.2138, lng: 75.8648, radiusKm: 5.5, state: 'Rajasthan' },
  Ajmer: { lat: 26.4499, lng: 74.6399, radiusKm: 5.0, state: 'Rajasthan' },
  Gwalior: { lat: 26.2183, lng: 78.1828, radiusKm: 5.5, state: 'Madhya Pradesh' },
  Jabalpur: { lat: 23.1815, lng: 79.9864, radiusKm: 5.5, state: 'Madhya Pradesh' },
  Jamshedpur: { lat: 22.8046, lng: 86.2029, radiusKm: 5.5, state: 'Jharkhand' },
  Cuttack: { lat: 20.4625, lng: 85.883, radiusKm: 5.0, state: 'Odisha' },
  Aurangabad: { lat: 19.8762, lng: 75.3433, radiusKm: 5.5, state: 'Maharashtra' },

  // ---------------- Bengaluru localities ----------------
  Koramangala: { lat: 12.9352, lng: 77.6245, radiusKm: 1.8, parentCity: 'Bengaluru', state: 'Karnataka' },
  Indiranagar: { lat: 12.9784, lng: 77.6408, radiusKm: 1.6, parentCity: 'Bengaluru', state: 'Karnataka' },
  Whitefield: { lat: 12.9698, lng: 77.7499, radiusKm: 2.5, parentCity: 'Bengaluru', state: 'Karnataka' },
  'HSR Layout': { lat: 12.9116, lng: 77.6389, radiusKm: 1.8, parentCity: 'Bengaluru', state: 'Karnataka' },
  'Electronic City': { lat: 12.8452, lng: 77.6602, radiusKm: 2.5, parentCity: 'Bengaluru', state: 'Karnataka' },
  Jayanagar: { lat: 12.9308, lng: 77.5838, radiusKm: 1.8, parentCity: 'Bengaluru', state: 'Karnataka' },
  'BTM Layout': { lat: 12.9166, lng: 77.6101, radiusKm: 1.6, parentCity: 'Bengaluru', state: 'Karnataka' },
  Marathahalli: { lat: 12.9591, lng: 77.6974, radiusKm: 1.8, parentCity: 'Bengaluru', state: 'Karnataka' },
  Yelahanka: { lat: 13.1007, lng: 77.5963, radiusKm: 2.4, parentCity: 'Bengaluru', state: 'Karnataka' },
  Hebbal: { lat: 13.0358, lng: 77.597, radiusKm: 1.8, parentCity: 'Bengaluru', state: 'Karnataka' },
  Malleswaram: { lat: 13.0055, lng: 77.5692, radiusKm: 1.5, parentCity: 'Bengaluru', state: 'Karnataka' },
  Rajajinagar: { lat: 12.9982, lng: 77.553, radiusKm: 1.6, parentCity: 'Bengaluru', state: 'Karnataka' },
  Bellandur: { lat: 12.926, lng: 77.6762, radiusKm: 1.8, parentCity: 'Bengaluru', state: 'Karnataka' },
  Sarjapur: { lat: 12.9081, lng: 77.6956, radiusKm: 2.4, parentCity: 'Bengaluru', state: 'Karnataka' },
  'JP Nagar': { lat: 12.9063, lng: 77.5857, radiusKm: 2.0, parentCity: 'Bengaluru', state: 'Karnataka' },

  // ---------------- Mumbai localities ----------------
  Andheri: { lat: 19.1136, lng: 72.8697, radiusKm: 2.2, parentCity: 'Mumbai', state: 'Maharashtra' },
  Bandra: { lat: 19.0596, lng: 72.8295, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Dadar: { lat: 19.0178, lng: 72.8478, radiusKm: 1.5, parentCity: 'Mumbai', state: 'Maharashtra' },
  Borivali: { lat: 19.2307, lng: 72.8567, radiusKm: 2.2, parentCity: 'Mumbai', state: 'Maharashtra' },
  Powai: { lat: 19.1176, lng: 72.906, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Malad: { lat: 19.1874, lng: 72.8484, radiusKm: 2.0, parentCity: 'Mumbai', state: 'Maharashtra' },
  Goregaon: { lat: 19.1663, lng: 72.8526, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Juhu: { lat: 19.1075, lng: 72.8263, radiusKm: 1.5, parentCity: 'Mumbai', state: 'Maharashtra' },
  Colaba: { lat: 18.9067, lng: 72.8147, radiusKm: 1.5, parentCity: 'Mumbai', state: 'Maharashtra' },
  Worli: { lat: 19.0176, lng: 72.8162, radiusKm: 1.5, parentCity: 'Mumbai', state: 'Maharashtra' },
  Kurla: { lat: 19.0726, lng: 72.8845, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Chembur: { lat: 19.0522, lng: 72.9005, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Ghatkopar: { lat: 19.086, lng: 72.9082, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Mulund: { lat: 19.1726, lng: 72.9565, radiusKm: 1.8, parentCity: 'Mumbai', state: 'Maharashtra' },
  Vashi: { lat: 19.0771, lng: 72.9986, radiusKm: 1.8, parentCity: 'Navi Mumbai', state: 'Maharashtra' },

  // ---------------- Delhi NCR localities ----------------
  'Connaught Place': { lat: 28.6315, lng: 77.2167, radiusKm: 1.5, parentCity: 'Delhi', state: 'Delhi' },
  Saket: { lat: 28.5245, lng: 77.2066, radiusKm: 1.8, parentCity: 'Delhi', state: 'Delhi' },
  Dwarka: { lat: 28.5921, lng: 77.046, radiusKm: 2.8, parentCity: 'Delhi', state: 'Delhi' },
  Rohini: { lat: 28.7495, lng: 77.0565, radiusKm: 2.5, parentCity: 'Delhi', state: 'Delhi' },
  'Karol Bagh': { lat: 28.6519, lng: 77.1905, radiusKm: 1.5, parentCity: 'Delhi', state: 'Delhi' },
  'Lajpat Nagar': { lat: 28.5677, lng: 77.2433, radiusKm: 1.5, parentCity: 'Delhi', state: 'Delhi' },
  'Hauz Khas': { lat: 28.5494, lng: 77.2001, radiusKm: 1.6, parentCity: 'Delhi', state: 'Delhi' },
  'Vasant Kunj': { lat: 28.5293, lng: 77.1541, radiusKm: 2.0, parentCity: 'Delhi', state: 'Delhi' },
  Janakpuri: { lat: 28.6219, lng: 77.0878, radiusKm: 1.8, parentCity: 'Delhi', state: 'Delhi' },
  Pitampura: { lat: 28.7033, lng: 77.1322, radiusKm: 1.8, parentCity: 'Delhi', state: 'Delhi' },
  'Cyber City': { lat: 28.495, lng: 77.0895, radiusKm: 1.5, parentCity: 'Gurugram', state: 'Haryana' },

  // ---------------- Hyderabad localities ----------------
  Gachibowli: { lat: 17.4401, lng: 78.3489, radiusKm: 2.2, parentCity: 'Hyderabad', state: 'Telangana' },
  'HITEC City': { lat: 17.4435, lng: 78.3772, radiusKm: 1.8, parentCity: 'Hyderabad', state: 'Telangana' },
  Madhapur: { lat: 17.4486, lng: 78.3908, radiusKm: 1.6, parentCity: 'Hyderabad', state: 'Telangana' },
  'Banjara Hills': { lat: 17.4156, lng: 78.4347, radiusKm: 1.8, parentCity: 'Hyderabad', state: 'Telangana' },
  'Jubilee Hills': { lat: 17.4326, lng: 78.4071, radiusKm: 1.8, parentCity: 'Hyderabad', state: 'Telangana' },
  Kondapur: { lat: 17.4622, lng: 78.3568, radiusKm: 1.8, parentCity: 'Hyderabad', state: 'Telangana' },
  Kukatpally: { lat: 17.4948, lng: 78.3996, radiusKm: 2.2, parentCity: 'Hyderabad', state: 'Telangana' },
  Begumpet: { lat: 17.4447, lng: 78.4664, radiusKm: 1.6, parentCity: 'Hyderabad', state: 'Telangana' },
  Ameerpet: { lat: 17.4375, lng: 78.4483, radiusKm: 1.4, parentCity: 'Hyderabad', state: 'Telangana' },

  // ---------------- Pune localities ----------------
  Hinjewadi: { lat: 18.5913, lng: 73.7389, radiusKm: 2.5, parentCity: 'Pune', state: 'Maharashtra' },
  Kothrud: { lat: 18.5074, lng: 73.8077, radiusKm: 1.8, parentCity: 'Pune', state: 'Maharashtra' },
  Baner: { lat: 18.559, lng: 73.7868, radiusKm: 1.8, parentCity: 'Pune', state: 'Maharashtra' },
  Wakad: { lat: 18.5987, lng: 73.7688, radiusKm: 1.8, parentCity: 'Pune', state: 'Maharashtra' },
  'Viman Nagar': { lat: 18.5679, lng: 73.9143, radiusKm: 1.6, parentCity: 'Pune', state: 'Maharashtra' },
  'Koregaon Park': { lat: 18.5362, lng: 73.894, radiusKm: 1.4, parentCity: 'Pune', state: 'Maharashtra' },
  Hadapsar: { lat: 18.5089, lng: 73.926, radiusKm: 2.2, parentCity: 'Pune', state: 'Maharashtra' },
  Shivajinagar: { lat: 18.5308, lng: 73.8475, radiusKm: 1.5, parentCity: 'Pune', state: 'Maharashtra' },
  Kharadi: { lat: 18.5515, lng: 73.9348, radiusKm: 1.8, parentCity: 'Pune', state: 'Maharashtra' },

  // ---------------- Chennai localities ----------------
  'T Nagar': { lat: 13.0418, lng: 80.2341, radiusKm: 1.5, parentCity: 'Chennai', state: 'Tamil Nadu' },
  Adyar: { lat: 13.0012, lng: 80.2565, radiusKm: 1.6, parentCity: 'Chennai', state: 'Tamil Nadu' },
  Velachery: { lat: 12.9815, lng: 80.218, radiusKm: 1.8, parentCity: 'Chennai', state: 'Tamil Nadu' },
  'Anna Nagar': { lat: 13.085, lng: 80.2101, radiusKm: 1.8, parentCity: 'Chennai', state: 'Tamil Nadu' },
  Guindy: { lat: 13.0067, lng: 80.2206, radiusKm: 1.6, parentCity: 'Chennai', state: 'Tamil Nadu' },
  Tambaram: { lat: 12.9249, lng: 80.1, radiusKm: 2.2, parentCity: 'Chennai', state: 'Tamil Nadu' },
  Porur: { lat: 13.0382, lng: 80.1565, radiusKm: 1.8, parentCity: 'Chennai', state: 'Tamil Nadu' },
  Mylapore: { lat: 13.0368, lng: 80.2676, radiusKm: 1.4, parentCity: 'Chennai', state: 'Tamil Nadu' },

  // ---------------- Kolkata localities ----------------
  'Salt Lake': { lat: 22.5867, lng: 88.4171, radiusKm: 2.2, parentCity: 'Kolkata', state: 'West Bengal' },
  'Park Street': { lat: 22.5535, lng: 88.3525, radiusKm: 1.2, parentCity: 'Kolkata', state: 'West Bengal' },
  Howrah: { lat: 22.5958, lng: 88.2636, radiusKm: 3.0, parentCity: 'Kolkata', state: 'West Bengal' },
  'New Town': { lat: 22.5922, lng: 88.4847, radiusKm: 2.5, parentCity: 'Kolkata', state: 'West Bengal' },
  'Dum Dum': { lat: 22.642, lng: 88.4312, radiusKm: 2.0, parentCity: 'Kolkata', state: 'West Bengal' },
  Ballygunge: { lat: 22.528, lng: 88.3659, radiusKm: 1.5, parentCity: 'Kolkata', state: 'West Bengal' },
  Jadavpur: { lat: 22.4955, lng: 88.3709, radiusKm: 1.8, parentCity: 'Kolkata', state: 'West Bengal' },
};

export const MAP_BOUNDS = { minLat: 22.93, maxLat: 23.13, minLng: 72.44, maxLng: 72.69 };
export const INDIA_BOUNDS = { minLat: 6.5, maxLat: 35.8, minLng: 68.0, maxLng: 97.5 };

/** Simplified mainland India polygon vertices `[lat, lng]` for zero-network offline fallback rendering. */
export const INDIA_OUTLINE: [number, number][] = [
  [35.4, 74.6], [35.5, 76.8], [34.5, 77.9], [32.7, 78.9], [31.5, 78.7],
  [30.2, 80.2], [29.0, 80.1], [27.9, 81.9], [27.3, 84.5], [26.8, 88.1],
  [27.9, 88.9], [27.0, 89.2], [26.8, 91.6], [27.9, 94.0], [28.3, 96.2],
  [27.1, 97.0], [25.6, 95.1], [24.2, 94.3], [22.1, 93.0], [23.8, 91.2],
  [25.2, 92.2], [25.2, 89.9], [26.3, 88.8], [24.9, 88.1], [22.6, 89.0],
  [21.6, 87.9], [20.5, 86.9], [19.3, 85.0], [17.7, 83.3], [15.9, 81.1],
  [13.1, 80.3], [11.0, 79.8], [9.3, 79.3], [8.1, 77.5], [9.9, 76.2],
  [12.9, 74.8], [15.4, 73.8], [18.9, 72.8], [20.9, 72.8], [21.6, 72.5],
  [21.0, 71.7], [20.7, 70.4], [22.3, 69.0], [22.9, 70.1], [23.6, 68.5],
  [24.6, 69.0], [24.8, 71.1], [27.0, 69.6], [29.8, 73.6], [31.6, 74.6],
  [32.8, 74.2], [34.4, 73.8],
];

export const INDIA_OVERVIEW_CITIES = [
  'Delhi', 'Mumbai', 'Bengaluru', 'Hyderabad', 'Chennai', 'Kolkata',
  'Ahmedabad', 'Pune', 'Jaipur', 'Lucknow', 'Kochi', 'Guwahati',
];

const runtimeGeo = new Map<string, AreaGeo>();

export function registerRuntimeGeo(name: string, geo: AreaGeo): void {
  const key = name.trim().toLowerCase();
  if (key) runtimeGeo.set(key, geo);
}

export function geoFor(area: string): AreaGeo | null {
  return AREA_GEO[area] ?? runtimeGeo.get(area.trim().toLowerCase()) ?? null;
}

export function parentCityOf(area: string): string | null {
  return AREA_GEO[area]?.parentCity ?? null;
}

const PAN_INDIA_ALIASES: Record<string, string[]> = {
  Bengaluru: ['bangalore', 'बेंगलुरु', 'बंगलौर', 'બેંગલુરુ'],
  Mumbai: ['bombay', 'मुंबई', 'बंबई', 'મુંબઈ'],
  Delhi: ['new delhi', 'दिल्ली', 'नई दिल्ली', 'દિલ્હી'],
  Hyderabad: ['हैदराबाद', 'હૈદરાબાદ'],
  Pune: ['पुणे', 'પૂણે'],
  Chennai: ['madras', 'चेन्नई', 'ચેન્નઈ'],
  Kolkata: ['calcutta', 'कोलकाता', 'कलकत्ता'],
  Jaipur: ['जयपुर', 'જયપુર'],
  Lucknow: ['लखनऊ'],
  Gurugram: ['gurgaon', 'गुड़गांव', 'गुरुग्राम'],
  Noida: ['नोएडा'],
  Chandigarh: ['चंडीगढ़'],
  Indore: ['इंदौर', 'ઇન્દોર'],
  Bhopal: ['भोपाल'],
  Nagpur: ['नागपुर'],
  Patna: ['पटना'],
  Ranchi: ['रांची'],
  Bhubaneswar: ['भुवनेश्वर'],
  Guwahati: ['गुवाहाटी'],
  Kochi: ['cochin', 'कोच्चि'],
  Thiruvananthapuram: ['trivandrum', 'तिरुवनंतपुरम'],
  Kozhikode: ['calicut', 'कोझिकोड'],
  Mysuru: ['mysore', 'मैसूर'],
  Mangaluru: ['mangalore', 'मंगलुरु'],
  Visakhapatnam: ['vizag', 'विशाखापत्तनम'],
  Goa: ['panaji', 'ponda', 'गोवा', 'पणजी'],
  Prayagraj: ['allahabad', 'प्रयागराज', 'इलाहाबाद'],
  Varanasi: ['banaras', 'benares', 'वाराणसी', 'बनारस'],
  Puducherry: ['pondicherry', 'पुदुचेरी'],
  Hubballi: ['hubli', 'हुबली'],
  Aurangabad: ['chhatrapati sambhajinagar', 'औरंगाबाद'],
  Koramangala: ['कोरमंगला'],
  Indiranagar: ['इंदिरानगर'],
  Whitefield: ['व्हाइटफील्ड'],
  'HSR Layout': ['hsr', 'एचएसआर लेआउट'],
  'Electronic City': ['electronics city', 'ecity', 'e-city', 'electronic city phase 1', 'electronic city phase 2', 'electronics city phase 1', 'electronics city phase 2', 'इलेक्ट्रॉनिक सिटी'],
  Jayanagar: ['जयनगर'],
  'BTM Layout': ['btm', 'बीटीएम लेआउट'],
  Marathahalli: ['मराठाहल्ली'],
  Malleswaram: ['malleshwaram', 'मल्लेश्वरम'],
  Sarjapur: ['sarjapur road', 'सरजापुर'],
  'JP Nagar': ['j.p. nagar', 'जेपी नगर'],
  Andheri: ['andheri west', 'andheri east', 'अंधेरी'],
  Bandra: ['bandra west', 'bandra east', 'बांद्रा'],
  'Connaught Place': ['कनॉट प्लेस'],
  'HITEC City': ['hitech city', 'hi-tech city', 'हाईटेक सिटी'],
  Gachibowli: ['गचीबोवली'],
  Hinjewadi: ['hinjawadi', 'हिंजवडी'],
  'T Nagar': ['t. nagar', 'thyagaraya nagar', 'टी नगर'],
  'Salt Lake': ['bidhannagar', 'सॉल्ट लेक'],
  'Cyber City': ['dlf cyber city', 'साइबर सिटी'],
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const wb = (phrase: string) => new RegExp(`(^|[^a-z])${esc(phrase.toLowerCase())}([^a-z]|$)`, 'i');

const COMPILED_GEO_PLACES = Object.keys(AREA_GEO).map((name) => {
  const aliases = PAN_INDIA_ALIASES[name] ?? [];
  const asciiRes = [wb(name), ...aliases.filter((a) => /^[a-z0-9\s.\-]+$/i.test(a)).map(wb)];
  const uni = aliases.filter((a) => !/^[a-z0-9\s.\-]+$/i.test(a)).map((a) => a.toLowerCase());
  return { name, asciiRes, uni };
});

/** Fast (<1ms) exact word-boundary & Indian-script matcher over all ~140+ Pan-India cities/localities in AREA_GEO. */
export function matchIndiaPlaces(text: string): string[] {
  const lower = text.slice(0, 1200).toLowerCase();
  const found: string[] = [];
  for (const p of COMPILED_GEO_PLACES) {
    let hit = p.asciiRes.some((re) => re.test(lower));
    if (!hit && p.uni.length) hit = p.uni.some((u) => lower.includes(u));
    if (hit) found.push(p.name);
  }
  return found;
}
