# AI Speed Setup Guide

AI Speed feature allows intelligent speed adjustment based on dialogue content using an AI API.

## Configuration

### Step 1: Configure AI API

Add this code to configure your AI API endpoint. You can add it in the browser console or create a configuration file:

```javascript
// Configure AI Speed API
if (window.app && window.app.dialoguePage) {
    // Option 1: With API Key (recommended)
    window.app.dialoguePage.setAiSpeedApi(
        'https://your-ai-api-endpoint.com/speed-adjustment',
        'YOUR_API_KEY_HERE'
    );
    
    // Option 2: Without API Key (if your API doesn't require authentication)
    // window.app.dialoguePage.setAiSpeedApi('https://your-ai-api-endpoint.com/speed-adjustment');
}
```

### Step 2: Expected API Format

Your AI API should accept POST requests with the following format:

**Request:**
```json
{
    "text": "The dialogue text to analyze",
    "baseDelay": 3000,
    "context": {
        "purpose": "dialogue_speed_adjustment",
        "language": "auto-detect"
    }
}
```

**Response (Option 1 - Direct delay):**
```json
{
    "delay": 2500,
    "reason": "Short dialogue, faster speed"
}
```

**Response (Option 2 - Multiplier):**
```json
{
    "multiplier": 0.8,
    "reason": "Small dialogue"
}
```

**Response (Option 3 - Speed):**
```json
{
    "speed": 1.2,
    "reason": "Long dialogue needs more time"
}
```

### Step 3: API Authentication

If your API requires authentication, you can pass the API key:

- **Bearer Token**: The service will add `Authorization: Bearer YOUR_API_KEY` header
- **Query Parameter**: If API key is passed, it will be added as `?key=YOUR_API_KEY`
- **Custom Header**: Modify `ai-speed-service.js` to add custom headers if needed

## Features

- **Intelligent Speed Adjustment**: AI analyzes dialogue content and adjusts speed accordingly
- **Caching**: Responses are cached to avoid repeated API calls for the same dialogue
- **Fallback**: If AI API fails or is not configured, falls back to character-count based calculation
- **Flexible**: Works with or without AI API

## Usage

1. Enable "AI speed" checkbox in the speed control area
2. Configure your AI API using `setAiSpeedApi()` method
3. The system will automatically use AI for speed calculation when enabled

## Example AI API Implementation

Here's a simple example of what your AI API endpoint should do:

```python
# Python Flask example
from flask import Flask, request, jsonify

app = Flask(__name__)

@app.route('/speed-adjustment', methods=['POST'])
def calculate_speed():
    data = request.json
    text = data.get('text', '')
    base_delay = data.get('baseDelay', 3000)
    
    # Analyze text length and complexity
    char_count = len(text)
    
    # Calculate multiplier based on length
    if char_count < 30:
        multiplier = 0.7
    elif char_count <= 80:
        multiplier = 1.0
    else:
        multiplier = 1.5
    
    adjusted_delay = int(base_delay * multiplier)
    
    return jsonify({
        'delay': adjusted_delay,
        'multiplier': multiplier,
        'reason': f'Text length: {char_count} characters'
    })

if __name__ == '__main__':
    app.run()
```

## Notes

- The AI API is called asynchronously, so it won't block the UI
- If the API call fails, the system automatically falls back to the character-count method
- Responses are cached to improve performance
- Minimum delay is 500ms, maximum is 3x the base delay

## Troubleshooting

1. **AI Speed not working**: Check browser console for errors
2. **API not being called**: Verify `setAiSpeedApi()` was called correctly
3. **Fallback being used**: Check API response format matches expected format
4. **CORS errors**: Ensure your API allows CORS requests from your domain


