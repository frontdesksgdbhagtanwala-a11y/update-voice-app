// DOM Elements
const recordBtn = document.getElementById('recordBtn');
const statusIndicator = document.getElementById('statusIndicator');
const transcriptionArea = document.getElementById('transcriptionArea');
const copyBtn = document.getElementById('copyBtn');
const saveBtn = document.getElementById('saveBtn');
const learningLog = document.getElementById('learningLog');

// State
let isRecording = false;
let recognition = null;
let lastSpokenText = ""; // The raw text from API
let lastSpokenTimestamp = 0; // timestamp to avoid very quick repeats
let db = null;
let correctionMap = new Map(); // Cache for replacements

// Initialize IndexedDB
const initDB = () => {
    const request = indexedDB.open("UrduVoiceDB", 2); // Version 2 for schema update

    request.onupgradeneeded = (e) => {
        db = e.target.result;
        if (!db.objectStoreNames.contains("corrections")) {
            db.createObjectStore("corrections", { keyPath: "id", autoIncrement: true });
        }
        if (!db.objectStoreNames.contains("replacements")) {
            db.createObjectStore("replacements", { keyPath: "original" });
        }
    };

    request.onsuccess = (e) => {
        db = e.target.result;
        loadLearningData();
        loadReplacements();
    };

    request.onerror = (e) => {
        console.error("IndexedDB Error:", e.target.error);
    };
};

// Load Replacements into Memory
function loadReplacements() {
    if (!db) return;
    const transaction = db.transaction(["replacements"], "readonly");
    const store = transaction.objectStore("replacements");
    const request = store.getAll();

    request.onsuccess = () => {
        correctionMap.clear();
        request.result.forEach(item => {
            correctionMap.set(item.original, item.corrected);
        });
        console.log("Loaded corrections:", correctionMap.size);
    };
}

// Apply Learning (Corrections)
function applyCorrections(text) {
    let words = text.split(' ');
    let newWords = words.map(word => {
        // Check exact match
        if (correctionMap.has(word)) return correctionMap.get(word);
        // Check cleaned match (remove punctuation if needed, but keeping simple for now)
        return word;
    });

    // Also check full phrase if needed, but word-by-word is safer for now
    return newWords.join(' ');
}

// Web Speech API Setup
if ('webkitSpeechRecognition' in window || 'SpeechRecognition' in window) {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    recognition = new SpeechRecognition();
    recognition.lang = 'ur-PK'; // Urdu (Pakistan)
    recognition.continuous = true;
    recognition.interimResults = true;

    recognition.onstart = () => {
        isRecording = true;
        statusIndicator.textContent = "سن رہا ہے... (Listening)";
        statusIndicator.style.color = "#cf6679"; // Error/Red color for active
        recordBtn.innerHTML = '<span class="icon">⏹️</span> ریکارڈنگ روکیں';
        recordBtn.classList.add('recording');
    };

    recognition.onend = () => {
        isRecording = false;
        statusIndicator.textContent = "تیار ہے (Ready)";
        statusIndicator.style.color = "#03dac6";
        recordBtn.innerHTML = '<span class="icon">🎙️</span> ریکارڈنگ شروع کریں';
        recordBtn.classList.remove('recording');
    };

    recognition.onresult = (event) => {
        let interimTranscript = '';
        let finalTranscript = '';

        for (let i = event.resultIndex; i < event.results.length; ++i) {
            if (event.results[i].isFinal) {
                finalTranscript += event.results[i][0].transcript;
            } else {
                interimTranscript += event.results[i][0].transcript;
            }
        }

        if (finalTranscript) {
            finalTranscript = finalTranscript.trim();

            // ------------------------------
            // Improved Duplicate Guards
            // ------------------------------

            // 1. Exact duplicate of last spoken
            if (finalTranscript === lastSpokenText) {
                console.log("Ignored duplicate (exact match):", finalTranscript);
                return;
            }

            // 2. If transcription area already ends with this finalTranscript (suffix)
            if (transcriptionArea.value.trim().endsWith(finalTranscript)) {
                console.log("Ignored duplicate (already at end):", finalTranscript);
                return;
            }

            // 3. If last few words already include this finalTranscript (partial repeats)
            const lastWordsArray = transcriptionArea.value.split(" ").slice(-5);
            const last5 = lastWordsArray.join(" ").trim();
            if (last5 && finalTranscript && last5.includes(finalTranscript)) {
                console.log("Ignored duplicate (contained in last 5 words):", finalTranscript);
                return;
            }

            // 4. Time-based guard: if same text arrives too quickly, ignore (prevents loop)
            const now = Date.now();
            if (now - lastSpokenTimestamp < 1500 && finalTranscript.split(" ").slice(-3).join(" ") === lastSpokenText.split(" ").slice(-3).join(" ")) {
                // If within 1.5s and last 3 words match recent lastSpokenText, consider duplicate
                console.log("Ignored duplicate (rapid repeat):", finalTranscript);
                return;
            }

            // Passed guards — accept it
            lastSpokenText = finalTranscript;
            lastSpokenTimestamp = Date.now();

            // 2. Apply Learned Corrections
            let correctedText = applyCorrections(finalTranscript);

            // 3. Append to Textarea
            const currentContent = transcriptionArea.value;
            const separator = currentContent.length > 0 ? ' ' : '';

            // Highlight Police Terms (Visual only)
            const policeTerms = ['ایف آئی آر', 'ملزم', 'عدالت', 'تفتیش', 'بیان', 'گواہ', 'مجرم', 'تھانہ', 'رپورٹ'];
            let detectedTerms = [];
            policeTerms.forEach(term => {
                if (correctedText.includes(term)) detectedTerms.push(term);
            });
            if (detectedTerms.length > 0) {
                statusIndicator.textContent = `شناخت شدہ: ${detectedTerms.join(', ')}`;
                statusIndicator.style.color = "#bb86fc";
            }

            transcriptionArea.value = currentContent + separator + correctedText;
        } else {
            // Optionally show interim transcript somewhere if you add UI
            // For now we ignore interim handling except maybe log
            // console.log("Interim:", interimTranscript);
        }
    };

    recognition.onerror = (event) => {
        console.error("Speech Recognition Error:", event.error);
        if (event.error === 'no-speech') return; // Ignore no-speech errors
        statusIndicator.textContent = "خرابی: " + event.error;
        isRecording = false;
        recordBtn.classList.remove('recording');
    };
} else {
    alert("براؤزر سپورٹ نہیں کرتا۔ کروم استعمال کریں۔");
}

// Event Listeners
recordBtn.addEventListener('click', () => {
    if (!recognition) return;
    if (isRecording) {
        recognition.stop();
    } else {
        recognition.start();
    }
});

copyBtn.addEventListener('click', () => {
    transcriptionArea.select();
    document.execCommand('copy');
    statusIndicator.textContent = "کاپی ہو گیا!";
    setTimeout(() => statusIndicator.textContent = "تیار ہے", 2000);
});

saveBtn.addEventListener('click', () => {
    learnAndSave();
});

// Learning Logic
function learnAndSave() {
    if (!db) return;

    const currentText = transcriptionArea.value.trim();
    if (!currentText) return;

    // 1. Try to learn from the LAST segment
    // We assume the user might have corrected the last sentence.
    // We compare 'lastSpokenText' (Raw) with the end of 'currentText' (Edited).

    if (lastSpokenText && currentText.length > 0) {
        // Simple heuristic: Look at the last N words
        const spokenWords = lastSpokenText.split(' ');
        const writtenWords = currentText.split(' ');

        // If lengths match, we can map word-for-word (simple case)
        // This is a basic implementation. A real diff is complex.
        // We will just check the LAST word for now as a proof of concept.

        const lastSpoken = spokenWords[spokenWords.length - 1];
        const lastWritten = writtenWords[writtenWords.length - 1];

        if (lastSpoken !== lastWritten && lastSpoken.length > 1) {
            // User changed the last word!
            const transaction = db.transaction(["replacements"], "readwrite");
            const store = transaction.objectStore("replacements");
            store.put({ original: lastSpoken, corrected: lastWritten });

            statusIndicator.textContent = `سیکھ لیا: ${lastSpoken} -> ${lastWritten}`;
            loadReplacements(); // Reload map
        }
    }

    // 2. Save the full text as a dataset
    const transaction = db.transaction(["corrections"], "readwrite");
    const store = transaction.objectStore("corrections");

    const entry = {
        timestamp: new Date().toISOString(),
        text: currentText,
        type: "verified_transcript"
    };

    store.add(entry);

    transaction.oncomplete = () => {
        if (!statusIndicator.textContent.includes("سیکھ لیا")) {
            statusIndicator.textContent = "محفوظ ہو گیا (Saved)";
        }
        loadLearningData();
        setTimeout(() => statusIndicator.textContent = "تیار ہے", 3000);
    };
}

function loadLearningData() {
    if (!db) return;

    const transaction = db.transaction(["corrections"], "readonly");
    const store = transaction.objectStore("corrections");
    const request = store.getAll();

    request.onsuccess = () => {
        const data = request.result;
        learningLog.innerHTML = '';

        if (data.length === 0) {
            learningLog.innerHTML = '<div style="padding:10px;">کوئی ڈیٹا موجود نہیں</div>';
            return;
        }

        // Show last 5 entries
        data.slice(-5).reverse().forEach(item => {
            const div = document.createElement('div');
            div.style.borderBottom = "1px solid #333";
            div.style.padding = "8px";
            div.textContent = `[${new Date(item.timestamp).toLocaleTimeString()}] ${item.text.substring(0, 50)}...`;
            learningLog.appendChild(div);
        });
    };
}

// Start
initDB();
