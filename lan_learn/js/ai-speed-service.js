// AI Speed Service - Intelligent speed adjustment based on dialogue content
class AISpeedService {
    constructor() {
        this.apiUrl = null;
        this.apiKey = null;
        this.enabled = false;
        this.cache = new Map(); // Cache AI responses to avoid repeated API calls
        this.fallbackEnabled = true; // Use fallback calculation if API fails
    }

    /**
     * Configure AI API endpoint and key
     * @param {string} apiUrl - The AI API endpoint URL
     * @param {string} apiKey - Optional API key for authentication
     */
    setApiConfig(apiUrl, apiKey = null) {
        this.apiUrl = apiUrl;
        this.apiKey = apiKey;
        this.enabled = !!apiUrl;
    }

    /**
     * Check if AI API is configured
     * @returns {boolean}
     */
    isApiConfigured() {
        return this.enabled && !!this.apiUrl;
    }

    /**
     * Calculate optimal delay using AI API
     * Expected API response format: { delay: number, multiplier: number, reason: string }
     * Or: { speed: number } where speed is a multiplier (0.5 to 2.0)
     * 
     * @param {string} dialogueText - The dialogue text to analyze
     * @param {number} baseDelayMs - Base delay in milliseconds
     * @returns {Promise<number>} - Adjusted delay in milliseconds
     */
    async calculateOptimalDelay(dialogueText, baseDelayMs) {
        // If API not configured, use fallback
        if (!this.isApiConfigured()) {
            return this._fallbackCalculation(dialogueText, baseDelayMs);
        }

        // Check cache first (but use character count in key to differentiate)
        const textKey = dialogueText.replace(/<[^>]*>/g, '').trim();
        const cacheKey = `${textKey}-${baseDelayMs}`;
        if (this.cache.has(cacheKey)) {
            return this.cache.get(cacheKey);
        }

        try {
            // Call AI API
            const response = await this._callAiApi(dialogueText, baseDelayMs);
            
            // Process response
            let adjustedDelay = baseDelayMs;
            const charCount = dialogueText.replace(/<[^>]*>/g, '').trim().length;
            
            if (response.delay !== undefined) {
                // API returned direct delay value
                adjustedDelay = Math.max(500, Math.min(response.delay, baseDelayMs * 3));
            } else if (response.multiplier !== undefined) {
                // API returned multiplier - ensure it varies based on length
                let multiplier = response.multiplier;
                
                // Validate multiplier makes sense for text length
                if (charCount < 30 && multiplier > 0.9) {
                    console.warn(`AI returned multiplier ${multiplier} for short text (${charCount} chars), adjusting to 0.7`);
                    multiplier = 0.7;
                } else if (charCount > 80 && multiplier < 1.1) {
                    console.warn(`AI returned multiplier ${multiplier} for long text (${charCount} chars), adjusting to 1.5`);
                    multiplier = 1.5;
                }
                
                adjustedDelay = Math.max(500, Math.round(baseDelayMs * multiplier));
                console.log(`AI Speed: ${charCount} chars, multiplier: ${multiplier}, delay: ${adjustedDelay}ms`);
            } else if (response.speed !== undefined) {
                // API returned speed multiplier
                adjustedDelay = Math.max(500, Math.round(baseDelayMs * response.speed));
            } else {
                // Unknown format, use fallback
                console.warn('AI API returned unexpected format, using fallback');
                return this._fallbackCalculation(dialogueText, baseDelayMs);
            }

            // Cache the result
            this.cache.set(cacheKey, adjustedDelay);
            
            return adjustedDelay;
        } catch (error) {
            console.error('AI Speed API error:', error);
            
            // Use fallback if API fails
            if (this.fallbackEnabled) {
                return this._fallbackCalculation(dialogueText, baseDelayMs);
            }
            
            // Return base delay if fallback disabled
            return baseDelayMs;
        }
    }

    /**
     * Call AI API endpoint
     * @param {string} dialogueText - Dialogue text to analyze
     * @param {number} baseDelayMs - Base delay in milliseconds
     * @returns {Promise<Object>} - API response
     */
    async _callAiApi(dialogueText, baseDelayMs) {
        // Check if this is a Groq API endpoint
        const isGroqApi = this.apiUrl && this.apiUrl.includes('groq.com');
        
        let requestBody;
        let headers = {
            'Content-Type': 'application/json'
        };

        if (isGroqApi) {
            // Calculate character count for better AI analysis
            const charCount = dialogueText.replace(/<[^>]*>/g, '').trim().length;
            const wordCount = dialogueText.replace(/<[^>]*>/g, '').trim().split(/\s+/).filter(w => w.length > 0).length;
            
            // Groq API format (chat completions)
            requestBody = {
                model: 'llama-3.1-8b-instant', // Fast model for quick responses
                messages: [
                    {
                        role: 'system',
                        content: `You are a speed adjustment assistant. Analyze dialogue text length and return a JSON object with a "multiplier" field.
                        
CRITICAL RULES - Apply these EXACTLY based on character count:
- If dialogue has LESS than 30 characters: return multiplier between 0.6 and 0.8 (faster)
- If dialogue has 30-80 characters: return multiplier 1.0 (normal speed)
- If dialogue has MORE than 80 characters: return multiplier between 1.2 and 1.8 (slower, more time)

IMPORTANT: Longer dialogues MUST get higher multipliers. Do NOT return the same multiplier for all dialogues.
Base delay is ${baseDelayMs}ms. Return ONLY valid JSON: {"multiplier": number}`
                    },
                    {
                        role: 'user',
                        content: `Dialogue text: "${dialogueText}"
Character count: ${charCount}
Word count: ${wordCount}

Based on the character count (${charCount}), calculate the appropriate speed multiplier:
- If ${charCount} < 30: use 0.6-0.8
- If ${charCount} >= 30 and ${charCount} <= 80: use 1.0
- If ${charCount} > 80: use 1.2-1.8 (higher for longer text)

Return JSON: {"multiplier": number}`
                    }
                ],
                temperature: 0.1, // Lower temperature for more consistent results
                max_tokens: 100,
                response_format: { type: 'json_object' }
            };
        } else {
            // Custom API format
            requestBody = {
                text: dialogueText,
                baseDelay: baseDelayMs,
                context: {
                    purpose: 'dialogue_speed_adjustment',
                    language: 'auto-detect'
                }
            };
        }

        // Add API key if provided (Groq uses Bearer token)
        if (this.apiKey) {
            headers['Authorization'] = `Bearer ${this.apiKey}`;
        }

        const url = this.apiUrl;

        const response = await fetch(url, {
            method: 'POST',
            headers: headers,
            body: JSON.stringify(requestBody)
        });

        if (!response.ok) {
            const errorData = await response.json().catch(() => ({}));
            throw new Error(`AI API Error: ${response.status} - ${errorData.error?.message || 'Unknown error'}`);
        }

        const data = await response.json();
        
        // Process Groq API response
        if (isGroqApi && data.choices && data.choices[0]) {
            try {
                const content = data.choices[0].message.content;
                console.log('AI Response:', content);
                
                // Try to parse JSON
                let parsed;
                try {
                    parsed = JSON.parse(content);
                } catch (parseError) {
                    // If parsing fails, try to extract multiplier from text
                    const multiplierMatch = content.match(/["']?multiplier["']?\s*:\s*([0-9.]+)/i);
                    if (multiplierMatch) {
                        parsed = { multiplier: parseFloat(multiplierMatch[1]) };
                    } else {
                        // Try to find any number in the response
                        const numberMatch = content.match(/([0-9]+\.[0-9]+|[0-9]+)/);
                        if (numberMatch) {
                            const num = parseFloat(numberMatch[1]);
                            if (num >= 0.5 && num <= 2.0) {
                                parsed = { multiplier: num };
                            } else {
                                throw new Error('Invalid multiplier value');
                            }
                        } else {
                            throw new Error('Could not extract multiplier from response');
                        }
                    }
                }
                
                // Validate multiplier is in valid range
                if (parsed.multiplier !== undefined) {
                    if (parsed.multiplier < 0.5 || parsed.multiplier > 2.0) {
                        console.warn(`AI returned invalid multiplier ${parsed.multiplier}, clamping to valid range`);
                        parsed.multiplier = Math.max(0.5, Math.min(2.0, parsed.multiplier));
                    }
                }
                
                return parsed;
            } catch (e) {
                console.error('Failed to parse Groq API response:', e);
                throw new Error('Failed to parse Groq API response: ' + e.message);
            }
        }
        
        return data;
    }

    /**
     * Fallback calculation when AI API is not available or fails
     * Uses character count and text complexity
     * @param {string} dialogueText - Dialogue text
     * @param {number} baseDelayMs - Base delay in milliseconds
     * @returns {number} - Adjusted delay
     */
    _fallbackCalculation(dialogueText, baseDelayMs) {
        const textContent = dialogueText.replace(/<[^>]*>/g, '').trim();
        
        if (!textContent || textContent.length < 5) {
            return baseDelayMs;
        }

        const charCount = textContent.length;
        let multiplier = 1.0;
        
        // Calculate based on text length
        if (charCount < 30) {
            // Small dialogue: 60-80% of base delay
            multiplier = 0.6 + (charCount / 30) * 0.2;
        } else if (charCount <= 80) {
            // Medium dialogue: base delay
            multiplier = 1.0;
        } else {
            // Long dialogue: 120-180% of base delay
            const excessChars = charCount - 80;
            multiplier = 1.2 + Math.min((excessChars / 50) * 0.2, 0.6);
        }
        
        return Math.max(500, Math.round(baseDelayMs * multiplier));
    }

    /**
     * Clear cache
     */
    clearCache() {
        this.cache.clear();
    }

    /**
     * Get cache statistics
     * @returns {Object}
     */
    getCacheStats() {
        return {
            size: this.cache.size,
            enabled: this.enabled,
            apiConfigured: this.isApiConfigured()
        };
    }
}

// Export for use in other modules
if (typeof module !== 'undefined' && module.exports) {
    module.exports = AISpeedService;
}

