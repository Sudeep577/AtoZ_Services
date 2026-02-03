// Dialogue Page JavaScript
class DialoguePage {
    constructor() {
        this.originalDialogue = '';
        this.modifiedDialogue = [];
        this.allConversations = []; // Store all conversations with situation info
        this.conversationSituations = []; // Store situation for each conversation
        this.learnerNames = [];
        this.currentConversationIndex = 0;
        this.currentLineIndex = -1;
        this.isLoading = false;
        this.currentLanguage = 'English';
        this.selectedSituation = 'all'; // Currently selected situation

        // Auto-advance (dialog-to-dialog) settings
        this.autoAdvanceEnabled = true;
        this.autoAdvanceInitialDelayMs = 4000; // first line in a new conversation
        this.autoAdvanceDelayMs = 3000; // subsequent lines
        this.autoAdvanceTimeoutId = null;
        this.aiSpeedEnabled = false; // AI speed adjustment based on dialogue length (disabled by default)

        // Initialize AI Speed Service
        this.aiSpeedService = null;
        if (typeof AISpeedService !== 'undefined') {
            this.aiSpeedService = new AISpeedService();
        }

        // Keep initial-vs-normal gap consistent when changing speed via slider
        this.autoAdvanceInitialOffsetMs = Math.max(0, this.autoAdvanceInitialDelayMs - this.autoAdvanceDelayMs);
        this.init();
    }

    init() {
        this.setupEventListeners();
        
        // Configure AI Speed API with provided API key
        this.configureAiSpeedApi();
        
        console.log('Dialogue Page initialized');
    }

    /**
     * Configure AI Speed API with the provided API key
     * Update the API endpoint URL if needed
     */
    configureAiSpeedApi() {
        if (this.aiSpeedService) {
            // API Key
            const apiKey = '';
            
            // API Endpoint URL - Update this with your actual AI API endpoint
            // For Groq API, you might use: 'https://api.groq.com/openai/v1/chat/completions'
            // Or your custom endpoint for speed adjustment
            const apiUrl = 'https://api.groq.com/openai/v1/chat/completions';
            
            // Configure the API
            this.setAiSpeedApi(apiUrl, apiKey);
            console.log('AI Speed API configured with provided API key');
        }
    }

    setupEventListeners() {
        // Situation selector
        const situationSelector = document.getElementById('situation-selector');
        if (situationSelector) {
            situationSelector.addEventListener('change', (e) => {
                this.setSelectedSituation(e.target.value);
            });
        }

        // Conversation selector
        const conversationSelector = document.getElementById('conversation-selector');
        if (conversationSelector) {
            conversationSelector.addEventListener('change', (e) => {
                this.setCurrentConversation(parseInt(e.target.value));
            });
        }

        // Navigation buttons
        const prevConversationBtn = document.getElementById('prev-conversation-btn');
        const nextConversationBtn = document.getElementById('next-conversation-btn');
        const prevLineBtn = document.getElementById('prev-line-btn');
        const nextLineBtn = document.getElementById('next-line-btn');
        const toggleAutoAdvanceBtn = document.getElementById('toggle-auto-advance-btn');
        const speedSlider = document.getElementById('speed-slider');

        if (prevConversationBtn) {
            prevConversationBtn.addEventListener('click', () => this.previousConversation());
        }

        if (nextConversationBtn) {
            nextConversationBtn.addEventListener('click', () => this.nextConversation());
        }

        if (prevLineBtn) {
            prevLineBtn.addEventListener('click', () => this.previousLine());
        }

        if (nextLineBtn) {
            nextLineBtn.addEventListener('click', () => this.nextLine());
        }

        if (toggleAutoAdvanceBtn) {
            toggleAutoAdvanceBtn.addEventListener('click', () => this.toggleAutoAdvance());
            this._syncAutoAdvanceButton();
        }

        if (speedSlider) {
            this._initSpeedSlider(speedSlider);
            speedSlider.addEventListener('input', (e) => {
                const value = parseInt(e.target.value, 10);
                this.setAutoAdvanceSpeed(value);
            });
        }

        // AI Speed toggle
        const aiSpeedToggle = document.getElementById('ai-speed-toggle');
        if (aiSpeedToggle) {
            aiSpeedToggle.checked = this.aiSpeedEnabled;
            aiSpeedToggle.addEventListener('change', async (e) => {
                await this.setAiSpeedEnabled(e.target.checked);
            });
        }
    }

    _initSpeedSlider(speedSlider) {
        // Ensure default knob starts in the middle based on current code value
        const min = 1000;
        const max = Math.max(min + 1000, (this.autoAdvanceDelayMs * 2) - min);
        speedSlider.min = String(min);
        speedSlider.max = String(max);
        speedSlider.step = '250';
        speedSlider.value = String(this.autoAdvanceDelayMs);
        this._updateSpeedValueUI(this.autoAdvanceDelayMs);
    }

    _updateSpeedValueUI(delayMs) {
        const el = document.getElementById('speed-value');
        if (!el) return;
        el.textContent = `${(delayMs / 1000).toFixed(1)}s`;
    }

    setAutoAdvanceSpeed(delayMs) {
        const safeDelayMs = Math.max(250, Number.isFinite(delayMs) ? delayMs : this.autoAdvanceDelayMs);
        this.autoAdvanceDelayMs = safeDelayMs;
        this.autoAdvanceInitialDelayMs = safeDelayMs + this.autoAdvanceInitialOffsetMs;
        this._updateSpeedValueUI(safeDelayMs);

        // If currently running, reschedule with new speed
        // Delay will be adjusted based on dialogue length (async if using AI)
        if (this.autoAdvanceEnabled) {
            if (this._hasNextLine() || this._hasNextConversation()) {
                const baseDelay = this._isAtFirstLearnerLine()
                    ? this.autoAdvanceInitialDelayMs
                    : this.autoAdvanceDelayMs;
                this._getDialogueLengthBasedDelay(baseDelay).then(adjustedDelay => {
                    this._scheduleAutoAdvance(adjustedDelay);
                });
            } else {
                this.stopAutoAdvance();
            }
        }
    }

    toggleAutoAdvance() {
        this.autoAdvanceEnabled = !this.autoAdvanceEnabled;

        if (!this.autoAdvanceEnabled) {
            this.stopAutoAdvance();
        } else {
            // When resuming, prefer the "initial delay" if currently at the first learner line
            // Delay will be adjusted based on dialogue length (async if using AI)
            if (this._hasNextLine() || this._hasNextConversation()) {
                const baseDelay = this._isAtFirstLearnerLine()
                    ? this.autoAdvanceInitialDelayMs
                    : this.autoAdvanceDelayMs;
                this._getDialogueLengthBasedDelay(baseDelay).then(adjustedDelay => {
                    this._scheduleAutoAdvance(adjustedDelay);
                });
            }
        }

        this._syncAutoAdvanceButton();
    }

    _isAtFirstLearnerLine() {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) return false;
        if (this.currentLineIndex < 0) return false;

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        const firstLearnerLineIndex = lines.findIndex(line => line.includes('learner-name'));
        return firstLearnerLineIndex >= 0 && this.currentLineIndex === firstLearnerLineIndex;
    }

    _syncAutoAdvanceButton() {
        const btn = document.getElementById('toggle-auto-advance-btn');
        if (!btn) return;

        const isPaused = !this.autoAdvanceEnabled;
        btn.classList.toggle('is-paused', isPaused);
        btn.title = isPaused ? 'Resume auto scroll' : 'Pause auto scroll';
        btn.setAttribute('aria-label', isPaused ? 'Resume auto scroll' : 'Pause auto scroll');

        // Swap icon (lucide)
        btn.innerHTML = `<i data-lucide="${isPaused ? 'play' : 'pause'}"></i>`;
        if (typeof lucide !== 'undefined') {
            lucide.createIcons();
        }
    }

    stopAutoAdvance() {
        if (this.autoAdvanceTimeoutId) {
            clearTimeout(this.autoAdvanceTimeoutId);
            this.autoAdvanceTimeoutId = null;
        }
    }

    async resumeAutoAdvance() {
        if (!this.autoAdvanceEnabled) return;
        if (this.isLoading) return;
        if (!this._hasNextLine() && !this._hasNextConversation()) return;
        // Calculate delay based on current line's length (async if using AI)
        const adjustedDelay = await this._getDialogueLengthBasedDelay(this.autoAdvanceDelayMs);
        await this._scheduleAutoAdvance(adjustedDelay);
    }

    async setAiSpeedEnabled(enabled) {
        this.aiSpeedEnabled = enabled;
        
        // If currently running, reschedule with new AI speed setting
        if (this.autoAdvanceEnabled) {
            if (this._hasNextLine() || this._hasNextConversation()) {
                const baseDelay = this._isAtFirstLearnerLine()
                    ? this.autoAdvanceInitialDelayMs
                    : this.autoAdvanceDelayMs;
                const adjustedDelay = await this._getDialogueLengthBasedDelay(baseDelay);
                await this._scheduleAutoAdvance(adjustedDelay);
            }
        }
    }

    /**
     * Configure AI Speed API
     * @param {string} apiUrl - AI API endpoint URL
     * @param {string} apiKey - Optional API key
     */
    setAiSpeedApi(apiUrl, apiKey = null) {
        if (this.aiSpeedService) {
            this.aiSpeedService.setApiConfig(apiUrl, apiKey);
            console.log('AI Speed API configured:', apiUrl);
        } else {
            console.warn('AI Speed Service not available. Make sure ai-speed-service.js is loaded.');
        }
    }

    async _getDialogueLengthBasedDelay(baseDelayMs) {
        // If AI speed is disabled, return base delay without adjustment
        if (!this.aiSpeedEnabled) {
            return baseDelayMs;
        }

        // Get current line text to calculate its length
        if (this.currentConversationIndex >= this.modifiedDialogue.length) {
            return baseDelayMs;
        }
        if (this.currentLineIndex < 0) {
            return baseDelayMs;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        
        if (this.currentLineIndex >= lines.length) {
            return baseDelayMs;
        }

        const currentLine = lines[this.currentLineIndex];
        
        // Extract text content (remove HTML tags and get actual text length)
        const textContent = currentLine.replace(/<[^>]*>/g, '').trim();
        
        // Skip empty lines or conversation headers
        if (!textContent || textContent.startsWith('Conversation ') || textContent.length < 5) {
            return baseDelayMs;
        }

        // Use AI Service if configured, otherwise use fallback
        if (this.aiSpeedService && this.aiSpeedService.isApiConfigured()) {
            try {
                const aiDelay = await this.aiSpeedService.calculateOptimalDelay(textContent, baseDelayMs);
                return aiDelay;
            } catch (error) {
                console.error('AI Speed calculation failed, using fallback:', error);
                // Fall through to fallback calculation
            }
        }

        // Fallback calculation (same as before)
        const charCount = textContent.length;
        let multiplier = 1.0;
        
        if (charCount < 30) {
            multiplier = 0.6 + (charCount / 30) * 0.2;
        } else if (charCount <= 80) {
            multiplier = 1.0;
        } else {
            const excessChars = charCount - 80;
            multiplier = 1.2 + Math.min((excessChars / 50) * 0.2, 0.6);
        }
        
        const adjustedDelay = Math.max(500, Math.round(baseDelayMs * multiplier));
        return adjustedDelay;
    }

    async _scheduleAutoAdvance(delayMs) {
        if (!this.autoAdvanceEnabled) return;
        this.stopAutoAdvance();
        
        // Adjust delay based on current dialogue line length (async if using AI)
        const adjustedDelay = await this._getDialogueLengthBasedDelay(delayMs);
        
        this.autoAdvanceTimeoutId = setTimeout(() => {
            this.autoAdvanceTimeoutId = null;
            this._autoAdvanceTick();
        }, adjustedDelay);
    }

    async _autoAdvanceTick() {
        if (!this.autoAdvanceEnabled) return;
        if (this.isLoading) return;

        const didAdvance = this.nextLine({ fromAutoAdvance: true });
        if (didAdvance) {
            // Calculate delay based on the new current line's length (async if using AI)
            const adjustedDelay = await this._getDialogueLengthBasedDelay(this.autoAdvanceDelayMs);
            await this._scheduleAutoAdvance(adjustedDelay);
            return;
        }

        // If conversation ended, jump to next conversation automatically
        if (this._hasNextConversation()) {
            this.setCurrentConversation(this.currentConversationIndex + 1);
            return; // setCurrentConversation schedules the initial delay
        }

        // Last conversation finished
        this.stopAutoAdvance();
    }

    _hasNextLine() {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) return false;
        if (this.currentLineIndex < 0) return false;

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        return this.currentLineIndex < lines.length - 1;
    }

    _hasNextConversation() {
        return this.currentConversationIndex >= 0 &&
               this.currentConversationIndex < this.modifiedDialogue.length - 1;
    }

    async initializeWithLearners(learnerNames) {
        this.learnerNames = learnerNames || [];
        if (this.learnerNames.length === 0) {
            this.showError('No learners selected. Please go back and select learners.');
            return;
        }

        await this.loadDialogue();
    }

    async loadDialogue() {
        this.setLoading(true);
        
        try {
            // Use embedded dialogue data instead of fetching files
            if (typeof getDialogueForLanguage === 'undefined') {
                throw new Error('Dialogue data not loaded. Please ensure dialogue-data.js is included.');
            }
            
            const dialogueText = getDialogueForLanguage(this.currentLanguage);
            
            if (!dialogueText || dialogueText.trim() === '') {
                throw new Error(`No dialogue content found for language: ${this.currentLanguage}`);
            }

            this.originalDialogue = dialogueText;
            
            // Apply translation if needed
            await this.applyTranslation();
            
            this.processDialogue();
            this.populateConversationSelector();
            this.setCurrentConversation(0);
            
        } catch (error) {
            console.error('Error loading dialogue:', error);
            this.showError(`Failed to load dialogue script for ${this.currentLanguage}. Available languages: ${getAvailableLanguages().join(', ')}`);
            
            // Navigate back to home after a delay
            setTimeout(() => {
                if (app) {
                    app.showPage('home');
                }
            }, 5000);
        } finally {
            this.setLoading(false);
        }
    }

    async applyTranslation() {
        if (window.app && window.app.translationService) {
            const currentLang = window.app.translationService.getCurrentLanguage();
            if (currentLang !== 'en') {
                try {
                    // For Google Translate Widget, the translation happens automatically
                    // when the content is displayed. We just need to ensure the service is ready.
                    console.log(`Translation will be applied for language: ${currentLang}`);
                    
                    // Update language display
                    const currentLanguageElement = document.getElementById('current-language');
                    if (currentLanguageElement) {
                        const langName = window.app.translationService.getSupportedLanguages()[currentLang] || 'English';
                        currentLanguageElement.textContent = langName;
                    }
                } catch (error) {
                    console.error('Translation setup failed:', error);
                }
            }
        }
    }

    async refreshCurrentDialogue() {
        // Store current state
        const currentConversation = this.currentConversationIndex;
        const currentLine = this.currentLineIndex;
        
        // Reload dialogue with current translation
        await this.loadDialogue();
        
        // Restore state if possible
        if (currentConversation >= 0 && currentConversation < this.modifiedDialogue.length) {
            setTimeout(() => {
                this.setCurrentConversation(currentConversation);
                if (currentLine >= 0) {
                    this.currentLineIndex = currentLine;
                    this.displayConversation();
                    this.scrollToHighlightedLine();
                    if (this.autoAdvanceEnabled) {
                        this.resumeAutoAdvance();
                    }
                }
            }, 500);
        }
    }

    processDialogue() {
        if (!this.originalDialogue || this.learnerNames.length === 0) {
            return;
        }

        // Replace speaker names with learner names
        const modifiedText = this.replaceAllBeforeColonWithLearners(this.originalDialogue, this.learnerNames);
        
        // Split into conversations with situation information
        const result = this.splitIntoConversationsWithSituations(modifiedText);
        this.allConversations = result.conversations;
        this.conversationSituations = result.situations;
        
        // Filter conversations based on selected situation
        this.filterConversationsBySituation();
        
        // Populate situation selector
        this.populateSituationSelector();
    }

    replaceAllBeforeColonWithLearners(text, learners) {
        if (!text || !Array.isArray(learners) || learners.length === 0) {
            return text;
        }

        // Use systematic round-robin assignment instead of random
        let currentIndex = 0;

        return text.replace(
            /^(.+?)\s*:(.*)$/gm,
            (match, beforeColon, afterColon) => {
                // Get the next learner in sequence
                const assignedName = learners[currentIndex];
                
                // Move to next learner, cycling back to 0 when we reach the end
                currentIndex = (currentIndex + 1) % learners.length;

                // Replace names in the dialogue text with the assigned learner name
                const replacedText = this.replaceNamesInDialogue(afterColon, assignedName);

                return `<span class="learner-name"><strong>${assignedName}</strong></span>:<span class="conversation-text">${replacedText}</span>`;
            }
        );
    }

    /**
     * Replace names in dialogue text with the assigned learner name
     * Handles patterns like "I'm Jhon", "My name is Jhon", "I am Jhon", etc.
     * Avoids replacing place names like Chennai, Bangalore, Hyderabad, etc.
     * @param {string} dialogueText - The dialogue text to process
     * @param {string} learnerName - The learner name to replace with
     * @returns {string} - Processed dialogue text
     */
    replaceNamesInDialogue(dialogueText, learnerName) {
        if (!dialogueText || !learnerName) {
            return dialogueText;
        }

        // List of place names and other proper nouns that should NOT be replaced
        const placeNames = [
            'Chennai', 'Bangalore', 'Hyderabad', 'Mumbai', 'Delhi', 'Kolkata', 'Pune', 'Ahmedabad',
            'India', 'Karnataka', 'Tamil Nadu', 'Kerala', 'Andhra Pradesh', 'Telangana', 'Maharashtra',
            'Market', 'Shop', 'Temple', 'Church', 'Mosque', 'Hospital', 'Clinic', 'Office', 'School',
            'College', 'Home', 'House', 'Bus', 'Auto', 'Tea', 'Coffee', 'Restaurant', 'Park', 'Street',
            'Road', 'Beach', 'Town', 'City', 'Village', 'Area', 'Place', 'Location', 'Ground', 'Floor',
            'Room', 'Hall', 'Counter', 'Gate', 'Door', 'Window', 'Table', 'Sofa', 'Bed', 'Kitchen',
            'Bathroom', 'Garden', 'Library', 'Canteen', 'Lab', 'Pharmacy', 'Bank', 'Post Office',
            'Station', 'Stop', 'Stand', 'Junction', 'Cross', 'Circle', 'Square', 'Bridge', 'Building',
            'Apartment', 'Complex', 'Society', 'Neighbourhood', 'Community', 'Local', 'Nearby'
        ];

        // List of common words that should NOT be replaced (adjectives, adverbs, common phrases)
        const commonWords = [
            'fine', 'good', 'great', 'well', 'okay', 'ok', 'alright', 'sure', 'ready', 'here', 'there',
            'too', 'also', 'very', 'really', 'quite', 'pretty', 'much', 'many', 'some', 'any', 'all',
            'going', 'coming', 'doing', 'feeling', 'looking', 'waiting', 'trying', 'working', 'coming',
            'back', 'home', 'away', 'out', 'in', 'up', 'down', 'over', 'under', 'around', 'through',
            'today', 'tomorrow', 'yesterday', 'now', 'then', 'soon', 'later', 'early', 'late', 'busy',
            'tired', 'sleepy', 'hungry', 'thirsty', 'happy', 'sad', 'excited', 'worried', 'relaxed',
            'sure', 'sorry', 'thanks', 'thankful', 'grateful', 'pleased', 'glad', 'proud', 'confused',
            'better', 'best', 'worse', 'worst', 'same', 'different', 'new', 'old', 'young', 'fresh',
            'hot', 'cold', 'warm', 'cool', 'nice', 'bad', 'great', 'wonderful', 'amazing', 'perfect',
            'right', 'wrong', 'correct', 'true', 'false', 'real', 'sure', 'certain', 'maybe', 'perhaps'
        ];

        // Function to check if a word is a place name
        const isPlaceName = (word) => {
            return placeNames.some(place => place.toLowerCase() === word.toLowerCase());
        };

        // Function to check if a word is a common word that shouldn't be replaced
        const isCommonWord = (word) => {
            return commonWords.some(cw => cw.toLowerCase() === word.toLowerCase());
        };

        // List of common person names that should be replaced
        const commonPersonNames = ['Jhon', 'John', 'Alice', 'Bob', 'Mary', 'Tom', 'David', 'Sarah', 'Mike', 'Lisa'];

        // Function to check if a word is likely a person name
        const isPersonName = (word) => {
            // Check if it's a known person name
            if (commonPersonNames.some(pn => pn.toLowerCase() === word.toLowerCase())) {
                return true;
            }
            // If it's a common word or place name, it's not a person name
            if (isCommonWord(word) || isPlaceName(word)) {
                return false;
            }
            // For other capitalized words, be conservative - only replace if it's clearly a name context
            return false;
        };

        let replacedText = dialogueText;

        // Pattern: "I'm [Name]" or "I'm [Name]." or "I'm [Name],"
        // Only replace if it's clearly a person name, not common words
        replacedText = replacedText.replace(
            /I'?m\s+([A-Z][a-zA-Z]+)([.,!?]|\s|$)/gi,
            (match, name, punctuation) => {
                // Don't replace if it's already the learner name, a place name, or a common word
                if (name.toLowerCase() === learnerName.toLowerCase() || 
                    isPlaceName(name) || 
                    isCommonWord(name)) {
                    return match;
                }
                // Only replace if it's a known person name
                if (isPersonName(name)) {
                    return `I'm ${learnerName}${punctuation}`;
                }
                return match;
            }
        );

        // Pattern: "My name is [Name]" or "My name's [Name]"
        replacedText = replacedText.replace(
            /My\s+name\s+(?:is|'s)\s+([A-Z][a-zA-Z]+)([.,!?]|\s|$)/gi,
            (match, name, punctuation) => {
                // Don't replace if it's already the learner name, a place name, or a common word
                if (name.toLowerCase() === learnerName.toLowerCase() || 
                    isPlaceName(name) || 
                    isCommonWord(name)) {
                    return match;
                }
                // In "My name is" context, replace any capitalized word (likely a name)
                // unless it's a common word or place name
                return `My name is ${learnerName}${punctuation}`;
            }
        );

        // Pattern: "I am [Name]" - only replace person names, not common words
        replacedText = replacedText.replace(
            /I\s+am\s+([A-Z][a-zA-Z]+)([.,!?]|\s|$)/gi,
            (match, name, punctuation) => {
                // Don't replace if it's already the learner name, a place name, or a common word
                if (name.toLowerCase() === learnerName.toLowerCase() || 
                    isPlaceName(name) || 
                    isCommonWord(name)) {
                    return match;
                }
                // Only replace if it's a known person name
                if (isPersonName(name)) {
                    return `I am ${learnerName}${punctuation}`;
                }
                return match;
            }
        );

        // Pattern: "This is [Name]" - only replace if it's clearly a person name context
        replacedText = replacedText.replace(
            /This\s+is\s+([A-Z][a-zA-Z]+)([.,!?]|\s|$)/gi,
            (match, name, punctuation) => {
                if (name.toLowerCase() === learnerName.toLowerCase() || isPlaceName(name)) {
                    return match;
                }
                // Only replace common person names, not place names
                const commonPersonNames = ['Jhon', 'John', 'Alice', 'Bob', 'Mary', 'Tom'];
                if (commonPersonNames.some(pn => pn.toLowerCase() === name.toLowerCase())) {
                    return `This is ${learnerName}${punctuation}`;
                }
                return match;
            }
        );

        // Pattern: "[Name] here" (e.g., "Jhon here") - only for person names
        replacedText = replacedText.replace(
            /\b([A-Z][a-zA-Z]+)\s+here\b/gi,
            (match, name) => {
                if (name.toLowerCase() === learnerName.toLowerCase() || isPlaceName(name)) {
                    return match;
                }
                // Only replace common person names
                const commonPersonNames = ['Jhon', 'John', 'Alice', 'Bob', 'Mary', 'Tom', 'Bangalore'];
                if (commonPersonNames.some(pn => pn.toLowerCase() === name.toLowerCase()) && !isPlaceName(name)) {
                    return `${learnerName} here`;
                }
                return match;
            }
        );

        // Pattern: "I'm from [Place]" - NEVER replace place names here
        replacedText = replacedText.replace(
            /I'?m\s+from\s+([A-Z][a-zA-Z]+)([.,!?]|\s|$)/gi,
            (match, place, punctuation) => {
                // Never replace place names in "I'm from [Place]" context
                return match;
            }
        );

        // Pattern: Standalone name replacement - ONLY for common person names, avoid place names and common words
        commonPersonNames.forEach(name => {
            if (name.toLowerCase() !== learnerName.toLowerCase() && 
                !isPlaceName(name) && 
                !isCommonWord(name)) {
                // Replace standalone name only if it's not a place name or common word
                const nameRegex = new RegExp(`\\b${name}\\b`, 'gi');
                replacedText = replacedText.replace(nameRegex, (match, offset) => {
                    // Check context - don't replace if it's part of "from [Place]" or similar
                    const before = replacedText.substring(Math.max(0, offset - 20), offset);
                    
                    // Don't replace if it appears after "from", "in", "at", "to", "near", "around", "I'm", "I am"
                    if (/\b(from|in|at|to|near|around|of|the|I'?m|I\s+am)\s+$/i.test(before)) {
                        return match;
                    }
                    
                    // Don't replace if it's already the learner name
                    if (match.toLowerCase() === learnerName.toLowerCase()) {
                        return match;
                    }
                    
                    // Check if it's at the start of the dialogue or after punctuation
                    const charBefore = replacedText.substring(Math.max(0, offset - 1), offset);
                    if (offset === 0 || /[.:,;!?\s]/.test(charBefore)) {
                        return learnerName;
                    }
                    return match;
                });
            }
        });

        return replacedText;
    }


    splitIntoConversations(text) {
        const lines = text.split('\n');
        const conversations = [];
        let currentConversation = '';

        for (const line of lines) {
            if (line.includes('Conversation ') && currentConversation.trim() !== '') {
                conversations.push(currentConversation.trim());
                currentConversation = '';
            }
            currentConversation += line + '\n';
        }

        if (currentConversation.trim() !== '') {
            conversations.push(currentConversation.trim());
        }

        return conversations.filter(conv => conv.trim() !== '');
    }

    /**
     * Split dialogue into conversations and extract situation information
     * @param {string} text - The dialogue text
     * @returns {Object} - Object with conversations array and situations array
     */
    splitIntoConversationsWithSituations(text) {
        const lines = text.split('\n');
        const conversations = [];
        const situations = [];
        let currentConversation = '';
        let currentSituation = '';
        let isNewConversation = false;
        let linesAfterConversation = 0;

        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmedLine = line.trim();
            
            // Check if this is a new conversation (with or without emoji)
            if (trimmedLine.includes('Conversation ')) {
                // Save previous conversation if exists
                if (currentConversation.trim() !== '') {
                    conversations.push(currentConversation.trim());
                    situations.push(currentSituation || 'Unknown');
                }
                // Start new conversation
                currentConversation = line + '\n';
                currentSituation = '';
                isNewConversation = true;
                linesAfterConversation = 0;
                continue;
            }
            
            // After "Conversation X", look for situation in next few lines
            if (isNewConversation && trimmedLine !== '') {
                linesAfterConversation++;
                
                // Check if this is a Person line (dialogue starts)
                if (trimmedLine.match(/^Person\s+\d+:/i)) {
                    // If we haven't found situation yet, try to use previous one
                    if (!currentSituation && situations.length > 0) {
                        currentSituation = situations[situations.length - 1];
                    }
                    isNewConversation = false;
                    currentConversation += line + '\n';
                    continue;
                }
                
                // Situation title usually appears within first 3 lines after "Conversation X"
                // Situation titles: "Basic Introduction and Greetings", "At Market / Shop", etc.
                if (linesAfterConversation <= 3 && 
                    trimmedLine.length > 5 && 
                    !trimmedLine.match(/^Person\s+\d+:/i) &&
                    (trimmedLine.match(/^[A-Z]/) || 
                     trimmedLine.startsWith('At ') || 
                     trimmedLine.startsWith('In ') ||
                     trimmedLine.startsWith('Talking About') ||
                     trimmedLine.startsWith('Daily Common'))) {
                    // This looks like a situation title
                    currentSituation = trimmedLine;
                    currentConversation += line + '\n';
                    isNewConversation = false; // Situation found, continue with dialogue
                    continue;
                }
            }
            
            currentConversation += line + '\n';
        }

        // Add the last conversation
        if (currentConversation.trim() !== '') {
            conversations.push(currentConversation.trim());
            situations.push(currentSituation || 'Unknown');
        }

        return {
            conversations: conversations.filter(conv => conv.trim() !== ''),
            situations: situations
        };
    }

    /**
     * Get all unique situations from conversations
     * @returns {Array} - Array of unique situation names
     */
    getAllSituations() {
        const uniqueSituations = [...new Set(this.conversationSituations)];
        return uniqueSituations.filter(s => s && s !== 'Unknown').sort();
    }

    /**
     * Populate situation selector dropdown
     */
    populateSituationSelector() {
        const selector = document.getElementById('situation-selector');
        if (!selector) return;

        const situations = this.getAllSituations();
        
        // Keep "All Situations" option and add unique situations
        selector.innerHTML = '<option value="all">All Situations</option>';
        
        situations.forEach(situation => {
            const option = document.createElement('option');
            option.value = situation;
            option.textContent = situation;
            selector.appendChild(option);
        });
    }

    /**
     * Set selected situation and filter conversations
     * @param {string} situation - The situation to filter by, or 'all' for all situations
     */
    setSelectedSituation(situation) {
        this.selectedSituation = situation;
        this.filterConversationsBySituation();
        this.populateConversationSelector();
        
        // Reset to first conversation of filtered set
        if (this.modifiedDialogue.length > 0) {
            this.setCurrentConversation(0);
        } else {
            this.currentConversationIndex = -1;
            this.currentLineIndex = -1;
            this.displayConversation();
        }
    }

    /**
     * Filter conversations based on selected situation
     */
    filterConversationsBySituation() {
        if (this.selectedSituation === 'all') {
            // Show all conversations
            this.modifiedDialogue = [...this.allConversations];
        } else {
            // Filter conversations by selected situation
            this.modifiedDialogue = this.allConversations.filter((conv, index) => {
                return this.conversationSituations[index] === this.selectedSituation;
            });
        }
    }

    populateConversationSelector() {
        const selector = document.getElementById('conversation-selector');
        if (!selector) return;

        selector.innerHTML = '';
        
        this.modifiedDialogue.forEach((conversation, index) => {
            const option = document.createElement('option');
            option.value = index;
            option.textContent = `Conversation ${index + 1}`;
            selector.appendChild(option);
        });
    }

    setCurrentConversation(index) {
        if (index < 0 || index >= this.modifiedDialogue.length) {
            return;
        }

        this.currentConversationIndex = index;
        this.currentLineIndex = -1;
        this.stopAutoAdvance();
        
        // Update conversation selector
        const selector = document.getElementById('conversation-selector');
        if (selector) {
            selector.value = index;
        }

        // Display the conversation
        this.displayConversation();
        
        // Set current line to first learner line
        this.setFirstLearnerLine();

        // Auto-advance: first line should stay longer for every new conversation
        // Delay will be adjusted based on dialogue length (async if using AI)
        if (this.autoAdvanceEnabled) {
            this._getDialogueLengthBasedDelay(this.autoAdvanceInitialDelayMs).then(adjustedInitialDelay => {
                this._scheduleAutoAdvance(adjustedInitialDelay);
            });
        }
        this._syncAutoAdvanceButton();
        
        // Update navigation buttons
        this.updateNavigationButtons();
    }

    displayConversation() {
        const scriptText = document.getElementById('script-text');
        if (!scriptText || this.currentConversationIndex >= this.modifiedDialogue.length) {
            return;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        scriptText.innerHTML = this.renderHighlightedDialogue(conversation);
    }

    renderHighlightedDialogue(dialogue) {
        const lines = dialogue.split('\n');
        return lines.map((line, index) => {
            const isHighlighted = index === this.currentLineIndex;
            const trimmedLine = line.trim();
            
            // Detect "Conversation X" lines (smaller font)
            const isConversationNumber = trimmedLine.startsWith('Conversation ') && /^Conversation \d+/.test(trimmedLine);
            
            // Detect "Basic Introduction and Greetings" type titles (larger font, bold, underline)
            const isConversationTitle = trimmedLine.includes('Basic Introduction') || 
                                       (trimmedLine !== '' && !trimmedLine.includes(':') && 
                                        !isConversationNumber && trimmedLine.length > 10 && 
                                        !trimmedLine.match(/^Person \d+:/));
            
            let className = isHighlighted ? 'highlighted-line' : '';
            if (isConversationNumber) {
                className = className ? `${className} conversation-number` : 'conversation-number';
            } else if (isConversationTitle) {
                className = className ? `${className} conversation-title` : 'conversation-title';
            }
            
            const id = isHighlighted ? 'highlighted-line' : '';
            
            return `<div class="${className}" id="${id}">${line}</div>`;
        }).join('');
    }

    setFirstLearnerLine() {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) {
            return;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        
        // Find the first line that contains learner-name class
        const firstLearnerLineIndex = lines.findIndex(line => 
            line.includes('learner-name')
        );
        
        this.currentLineIndex = firstLearnerLineIndex >= 0 ? firstLearnerLineIndex : 0;
        this.displayConversation();
        this.scrollToHighlightedLine();
    }

    nextLine(options = {}) {
        if (this.currentConversationIndex >= this.modifiedDialogue.length) {
            return false;
        }

        const conversation = this.modifiedDialogue[this.currentConversationIndex];
        const lines = conversation.split('\n');
        let didAdvance = false;
        
        if (this.currentLineIndex < lines.length - 1) {
            this.currentLineIndex++;
            this.displayConversation();
            this.scrollToHighlightedLine();
            didAdvance = true;
        }
        
        this.updateNavigationButtons();

        // Manual navigation should restart auto-advance with normal delay (5s)
        if (!options.fromAutoAdvance && this.autoAdvanceEnabled) {
            this.resumeAutoAdvance();
        }

        return didAdvance;
    }

    previousLine() {
        if (this.currentLineIndex > 0) {
            this.currentLineIndex--;
            this.displayConversation();
            this.scrollToHighlightedLine();
        }
        
        this.updateNavigationButtons();

        // Manual navigation should restart auto-advance with normal delay (5s)
        if (this.autoAdvanceEnabled) {
            this.resumeAutoAdvance();
        }
    }

    nextConversation() {
        if (this.currentConversationIndex < this.modifiedDialogue.length - 1) {
            this.setCurrentConversation(this.currentConversationIndex + 1);
        }
    }

    previousConversation() {
        if (this.currentConversationIndex > 0) {
            this.setCurrentConversation(this.currentConversationIndex - 1);
        }
    }

    scrollToHighlightedLine() {
        const highlightedLine = document.getElementById('highlighted-line');
        if (highlightedLine) {
            highlightedLine.scrollIntoView({
                behavior: 'smooth',
                block: 'center'
            });
        }
    }

    updateNavigationButtons() {
        const prevConversationBtn = document.getElementById('prev-conversation-btn');
        const nextConversationBtn = document.getElementById('next-conversation-btn');
        const prevLineBtn = document.getElementById('prev-line-btn');
        const nextLineBtn = document.getElementById('next-line-btn');

        // Conversation navigation
        if (prevConversationBtn) {
            prevConversationBtn.disabled = this.currentConversationIndex <= 0;
        }
        
        if (nextConversationBtn) {
            nextConversationBtn.disabled = this.currentConversationIndex >= this.modifiedDialogue.length - 1;
        }

        // Line navigation
        if (prevLineBtn) {
            prevLineBtn.disabled = this.currentLineIndex <= 0;
        }
        
        if (nextLineBtn && this.currentConversationIndex < this.modifiedDialogue.length) {
            const conversation = this.modifiedDialogue[this.currentConversationIndex];
            const lines = conversation.split('\n');
            nextLineBtn.disabled = this.currentLineIndex >= lines.length - 1;
        }
    }

    setLoading(loading) {
        this.isLoading = loading;
        const scriptText = document.getElementById('script-text');
        
        if (scriptText) {
            if (loading) {
                scriptText.innerHTML = '<div class="loading">Loading dialogue...</div>';
            }
        }
    }

    showError(message) {
        const scriptText = document.getElementById('script-text');
        if (scriptText) {
            scriptText.innerHTML = `
                <div style="text-align: center; color: #ef4444; padding: 2rem;">
                    <h3>Error</h3>
                    <p>${message}</p>
                    <p style="margin-top: 1rem; font-size: 0.9rem; color: #666;">
                        Redirecting to home page in 5 seconds...
                    </p>
                </div>
            `;
        }
    }

    // Public methods
    setLanguage(language) {
        this.currentLanguage = language;
        const languageElement = document.getElementById('current-language');
        if (languageElement) {
            languageElement.textContent = language;
        }
    }

    getCurrentConversation() {
        return this.currentConversationIndex;
    }

    getCurrentLine() {
        return this.currentLineIndex;
    }

    getTotalConversations() {
        return this.modifiedDialogue.length;
    }

    getLearnerNames() {
        return this.learnerNames;
    }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = DialoguePage;
} 