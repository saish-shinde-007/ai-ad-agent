import React, { useState, useEffect, useRef } from 'react';

// --- (Avatar and Voice data remains the same) ---
const avatarImages = [
    { id: 'avatar-1', src: 'https://placehold.co/100x100/1e293b/a5b4fc?text=Avatar+1', name: 'John' },
    { id: 'avatar-2', src: 'https://placehold.co/100x100/1e293b/a5b4fc?text=Avatar+2', name: 'Jane' },
    { id: 'avatar-3', src: 'https://placehold.co/100x100/1e293b/a5b4fc?text=Avatar+3', name: 'Alex' },
];

const voiceOptions = [
    { name: 'Kore (Firm)', voiceName: 'Kore' },
    { name: 'Puck (Upbeat)', voiceName: 'Puck' },
    { name: 'Zephyr (Bright)', voiceName: 'Zephyr' },
    { name: 'Charon (Informative)', voiceName: 'Charon' },
];


const App = () => {
    // --- (State variables are mostly the same) ---
    const [productName, setProductName] = useState('');
    const [targetAudience, setTargetAudience] = useState('');
    const [keyFeatures, setKeyFeatures] = useState('');
    const [numVariations, setNumVariations] = useState(1);
    const [selectedAvatar, setSelectedAvatar] = useState(avatarImages[0].id);
    const [selectedVoice, setSelectedVoice] = useState(voiceOptions[0].voiceName);

    const [adVariations, setAdVariations] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    // MODIFIED: This state is no longer needed as we'll use a standard <video> player
    // const [currentPlayingAd, setCurrentPlayingAd] = useState(null);

    // --- (Helper functions like fetchWithBackoff, TTS, etc., remain the same) ---
    const fetchWithBackoff = async (url, options, retries = 3, delay = 1000) => {
        for (let i = 0; i < retries; i++) {
            try {
                const response = await fetch(url, options);
                if (response.status === 429 && i < retries - 1) {
                    await new Promise(resolve => setTimeout(resolve, delay * (2 ** i)));
                    continue;
                }
                return response;
            } catch (err) {
                if (i < retries - 1) {
                    await new Promise(resolve => setTimeout(resolve, delay * (2 ** i)));
                } else {
                    throw err;
                }
            }
        }
        throw new Error('API request failed after multiple retries.');
    };

    const generateTextContent = async (prompt) => {
        const apiKey = import.meta.env.VITE_API_KEY;
        const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-05-20:generateContent?key=${apiKey}`;

        const payload = { contents: [{ parts: [{ text: prompt }] }] };
        const response = await fetchWithBackoff(apiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        if (!response.ok) {
            throw new Error(`Text generation failed with status: ${response.status}`);
        }
        const result = await response.json();

        if (result.candidates && result.candidates.length > 0 && result.candidates[0].content) {
            return result.candidates[0].content.parts[0].text;
        }
        throw new Error("Invalid text generation response.");
    };

    const generateTTS = async (text, voiceName) => {
        try {
            const apiKey = import.meta.env.VITE_API_KEY;
            const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${apiKey}`;

            const payload = {
                contents: [{ parts: [{ text: text }] }],
                generationConfig: {
                    responseModalities: ["AUDIO"],
                    speechConfig: {
                        voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName } }
                    }
                },
                model: "gemini-2.5-flash-preview-tts"
            };

            const response = await fetchWithBackoff(apiUrl, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });

            if (!response.ok) {
                const errorBody = await response.json();
                console.error('TTS API Error:', errorBody);

                // Specific error handling for quota exceeded
                if (errorBody.error?.message && errorBody.error.message.includes('exceeded your current quota')) {
                    throw new Error("TTS generation failed: You have exceeded your current quota. Please check your billing details.");
                }

                throw new Error(`TTS generation failed: ${errorBody.error?.message || 'Unknown error'}`);
            }

            const result = await response.json();
            const part = result?.candidates?.[0]?.content?.parts?.[0];

            if (part?.inlineData?.data && part?.inlineData?.mimeType) {
                const sampleRateMatch = part.inlineData.mimeType.match(/rate=(\d+)/);
                const sampleRate = sampleRateMatch ? parseInt(sampleRateMatch[1], 10) : 16000;
                const pcmData = base64ToArrayBuffer(part.inlineData.data);
                const pcm16 = new Int16Array(pcmData);
                const wavBlob = pcmToWav(pcm16, sampleRate);
                return URL.createObjectURL(wavBlob);
            }
            throw new Error("Invalid TTS generation response.");
        } catch (error) {
            console.error(error);
            setError(error.message);
            return null;
        }
    };

    // --- (base64 and WAV conversion helpers remain the same) ---
    const base64ToArrayBuffer = (base64) => {
        const binaryString = window.atob(base64);
        const len = binaryString.length;
        const bytes = new Uint8Array(len);
        for (let i = 0; i < len; i++) {
            bytes[i] = binaryString.charCodeAt(i);
        }
        return bytes.buffer;
    };

    const pcmToWav = (pcmData, sampleRate) => {
        const dataLength = pcmData.length * 2;
        const buffer = new ArrayBuffer(44 + dataLength);
        const view = new DataView(buffer);
        let offset = 0;

        const writeString = (str) => {
            for (let i = 0; i < str.length; i++) {
                view.setUint8(offset++, str.charCodeAt(i));
            }
        };

        const writeUint16 = (value) => {
            view.setUint16(offset, value, true);
            offset += 2;
        };

        const writeUint32 = (value) => {
            view.setUint32(offset, value, true);
            offset += 4;
        };

        writeString('RIFF');
        writeUint32(36 + dataLength);
        writeString('WAVE');
        writeString('fmt ');
        writeUint32(16);
        writeUint16(1);
        writeUint16(1);
        writeUint32(sampleRate);
        writeUint32(sampleRate * 2);
        writeUint16(2);
        writeUint16(16);
        writeString('data');
        writeUint32(dataLength);

        for (let i = 0; i < pcmData.length; i++) {
            view.setInt16(offset, pcmData[i], true);
            offset += 2;
        }
        return new Blob([view], { type: 'audio/wav' });
    };

    // --- (Scene extraction is still useful for creating the prompt) ---
    const extractScenes = (script) => {
        const scenes = [];
        const lines = script.split('\n');
        let currentScene = null;
        const sceneRegex = /\[SCENE (\d+)\](.*)/i;

        for (const line of lines) {
            const trimmedLine = line.trim();
            const match = trimmedLine.match(sceneRegex);
            if (match) {
                if (currentScene) {
                    scenes.push(currentScene);
                }
                currentScene = {
                    id: `scene-${match[1]}`,
                    title: match[0],
                    description: '',
                };
            } else if (currentScene && trimmedLine) {
                currentScene.description += (currentScene.description ? ' ' : '') + trimmedLine;
            }
        }
        if (currentScene) {
            scenes.push(currentScene);
        }
        return scenes;
    };

    // NEW: Placeholder function for Veo video generation
    // Video generation is a long-running task. The process is:
    // 1. Start the job, which returns a job ID.
    // 2. Poll a status endpoint with the job ID until it's 'completed' or 'failed'.
    // 3. The final status response will contain the video URL.
    const generateVideo = async (prompt, onUpdate) => {
        console.log("Starting video generation with prompt:", prompt);
        onUpdate('processing');

        // --- Step 1: Start the generation job (simulated) ---
        // In a real scenario, this would be an API call like:
        // const startResponse = await fetch('https://api.google.com/veo/v1/generate', { ... });
        // const { jobId } = await startResponse.json();
        const jobId = `job_${Date.now()}`;
        console.log(`Video job started with ID: ${jobId}`);

        // --- Step 2 & 3: Poll for results (simulated) ---
        // We simulate the delay of video processing.
        await new Promise(resolve => setTimeout(resolve, 10000)); // Simulate 10-second processing time

        // Simulate a successful result
        const isSuccess = Math.random() > 0.1; // 90% chance of success for demo
        if (isSuccess) {
            console.log(`Job ${jobId} completed successfully.`);
            onUpdate('completed');
            // This would be the URL returned by the real API
            return 'https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4';
        } else {
            console.error(`Job ${jobId} failed.`);
            onUpdate('failed');
            throw new Error("Video generation failed. Please try a different prompt.");
        }
    };

    // MODIFIED: The main ad generation logic
    const generateAd = async () => {
        if (!productName || !targetAudience || !keyFeatures) {
            setError("Please fill out all fields to generate an ad.");
            return;
        }

        setLoading(true);
        setError('');
        setAdVariations(null);

        const initialAds = [];
        for (let i = 0; i < numVariations; i++) {
            initialAds.push({
                id: `ad-${i + 1}`,
                script: null,
                scenes: [],
                audioUrl: null,
                videoUrl: null,
                videoStatus: 'pending', // NEW: 'pending', 'processing', 'completed', 'failed'
                avatar: selectedAvatar,
                voice: selectedVoice
            });
        }
        setAdVariations(initialAds);

        try {
            for (let i = 0; i < numVariations; i++) {
                const scriptPrompt = `Act as an expert copywriter for video ads. Your task is to write a compelling, 30-second video ad script for a product. The ad should be fast-paced, engaging, and highlight the key features effectively.
                Product: ${productName}
                Target Audience: ${targetAudience}
                Key Features: ${keyFeatures}
                Structure the script as follows:
                [SCENE 1] - 0-5 seconds: A hook that grabs the audience's attention.
                [SCENE 2] - 6-15 seconds: Introduce the product and its main benefit.
                [SCENE 3] - 16-25 seconds: Visually demonstrate the key features and benefits.
                [SCENE 4] - 26-30 seconds: A clear and strong call to action.
                Do not include any pricing information. Use a confident, persuasive tone. Provide only the script, without any additional conversational text.`;

                // 1. Generate the script
                const scriptText = await generateTextContent(scriptPrompt);
                const scenes = extractScenes(scriptText);
                const fullNarration = scenes.map(s => s.description).join(' ');

                // Update state with the script
                setAdVariations(prevAds => prevAds.map(ad =>
                    ad.id === `ad-${i + 1}` ? { ...ad, script: scriptText, scenes } : ad
                ));

                // 2. Generate the full audio track in parallel
                const audioPromise = generateTTS(fullNarration, selectedVoice);

                // 3. Generate the video
                const videoPrompt = `Create a cinematic, high-quality 30-second video ad for '${productName}'. The ad should flow through these scenes: ${scenes.map(s => s.description).join('. ')}. Ensure smooth transitions between scenes. The style should be modern, vibrant, and professional.`;

                // The generateVideo function handles updating the status internally via callback
                const videoUrl = await generateVideo(videoPrompt, (status) => {
                    setAdVariations(prevAds => prevAds.map(ad =>
                        ad.id === `ad-${i + 1}` ? { ...ad, videoStatus: status } : ad
                    ));
                });

                const audioUrl = await audioPromise;

                // 4. Set the final URLs in the state
                setAdVariations(prevAds => prevAds.map(ad =>
                    ad.id === `ad-${i + 1}` ? { ...ad, videoUrl, audioUrl } : ad
                ));
            }
        } catch (err) {
            console.error('Ad Generation Error:', err);
            setError(err.message || "An unexpected error occurred. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    // --- (LoadingSpinner component is unchanged) ---
    const LoadingSpinner = () => (
        <div className="flex items-center justify-center">
            <div className="loading-spinner"></div>
        </div>
    );

    // REMOVED: The old complex slideshow-style VideoPlayer is no longer needed.
    // REMOVED: The old PlayButton for individual scene audio is no longer needed.

    // MODIFIED: This card now displays the script and the final video.
    const AdVariationCard = ({ ad, index }) => {
        const videoRef = useRef(null);
        const audioRef = useRef(null);

        // Sync video and audio playback
        useEffect(() => {
            const video = videoRef.current;
            const audio = audioRef.current;
            if (video && audio) {
                const syncPlay = () => audio.play();
                const syncPause = () => audio.pause();
                const syncSeek = () => audio.currentTime = video.currentTime;

                video.addEventListener('play', syncPlay);
                video.addEventListener('pause', syncPause);
                video.addEventListener('seeking', syncSeek);

                return () => {
                    video.removeEventListener('play', syncPlay);
                    video.removeEventListener('pause', syncPause);
                    video.removeEventListener('seeking', syncSeek);
                }
            }
        }, [ad.videoUrl, ad.audioUrl]);

        return (
            <div key={ad.id} className="card rounded-2xl p-6 h-full border-2 overflow-y-auto">
                <h2 className="text-xl font-bold text-white mb-4">Ad Variation {index + 1}</h2>
                <div className="space-y-4">
                    {ad.videoStatus === 'completed' && ad.videoUrl ? (
                        <div>
                            <h3 className="font-semibold text-gray-200 mb-2">Generated Video</h3>
                            <div className="relative aspect-video rounded-xl overflow-hidden border-2 border-[#30363d]">
                                <video ref={videoRef} src={ad.videoUrl} controls controlsList="nodownload" className="w-full h-full bg-black"></video>
                                {ad.audioUrl && <audio ref={audioRef} src={ad.audioUrl} className="hidden"></audio>}
                            </div>
                        </div>
                    ) : (
                        <div className="aspect-video rounded-xl bg-[#161b22] flex flex-col items-center justify-center text-center p-4 border-2 border-dashed border-[#30363d]">
                            <div className="loading-image-spinner"></div>
                            <p className="mt-4 font-semibold text-gray-300">
                                {ad.videoStatus === 'processing' ? 'Generating video, this may take a moment...' : 'Ready to generate.'}
                            </p>
                            <p className="text-sm text-gray-500">Video will appear here.</p>
                        </div>
                    )}

                    {ad.script && (
                        <div>
                            <h3 className="font-semibold text-gray-200 mb-2">Generated Script</h3>
                            <div className="p-4 rounded-lg bg-[#161b22] text-gray-300 text-sm whitespace-pre-wrap">
                                {ad.script}
                            </div>
                        </div>
                    )}
                </div>
            </div>
        );
    };

    // --- (Main JSX structure is mostly the same) ---
    return (
        <div className="p-6">
            <div className="container mx-auto p-4 card rounded-2xl shadow-lg border-2">
                <h1 className="text-3xl font-bold mb-2 text-center text-white">AI Ad Agent Prototype</h1>
                <p className="text-center text-gray-400 mb-8">
                    Generate ad variations with scripts, visuals, and voiceovers.
                </p>

                <div className="grid md:grid-cols-2 gap-6">
                    {/* Input Form */}
                    <div className="space-y-4">
                        <div>
                            <label htmlFor="productName" className="block text-sm font-medium text-gray-300 mb-1">Product Name</label>
                            <input type="text" id="productName" placeholder="e.g., 'EcoWater Bottle'" className="input w-full p-2 rounded-lg border-2" value={productName} onChange={(e) => setProductName(e.target.value)} />
                        </div>
                        <div>
                            <label htmlFor="targetAudience" className="block text-sm font-medium text-gray-300 mb-1">Target Audience</label>
                            <input type="text" id="targetAudience" placeholder="e.g., 'college students who are environmentally conscious'" className="input w-full p-2 rounded-lg border-2" value={targetAudience} onChange={(e) => setTargetAudience(e.target.value)} />
                        </div>
                        <div>
                            <label htmlFor="keyFeatures" className="block text-sm font-medium text-gray-300 mb-1">Key Features (comma-separated)</label>
                            <textarea id="keyFeatures" rows="3" placeholder="e.g., 'made from recycled materials, keeps water cold for 24 hours, sleek design, spill-proof'" className="input w-full p-2 rounded-lg border-2" value={keyFeatures} onChange={(e) => setKeyFeatures(e.target.value)}></textarea>
                        </div>
                        <div>
                            <label htmlFor="numVariations" className="block text-sm font-medium text-gray-300 mb-1">Number of Variations</label>
                            <input type="number" id="numVariations" min="1" max="5" value={numVariations} onChange={(e) => setNumVariations(parseInt(e.target.value, 10))} className="input w-full p-2 rounded-lg border-2" />
                        </div>
                        <div>
                            <label htmlFor="avatarSelect" className="block text-sm font-medium text-gray-300 mb-1">Select Avatar</label>
                            <div className="flex space-x-2">
                                {avatarImages.map(avatar => (
                                    <img
                                        key={avatar.id}
                                        src={avatar.src}
                                        alt={avatar.name}
                                        className={`w-16 h-16 rounded-full cursor-pointer transition-transform duration-200 transform hover:scale-105 ${selectedAvatar === avatar.id ? 'border-4 border-blue-500' : 'border-2 border-transparent'}`}
                                        onClick={() => setSelectedAvatar(avatar.id)}
                                    />
                                ))}
                            </div>
                        </div>
                        <div>
                            <label htmlFor="voiceSelect" className="block text-sm font-medium text-gray-300 mb-1">Select Voice Style</label>
                            <select id="voiceSelect" className="input w-full p-2 rounded-lg border-2" value={selectedVoice} onChange={(e) => setSelectedVoice(e.target.value)}>
                                {voiceOptions.map(voice => (
                                    <option key={voice.voiceName} value={voice.voiceName}>{voice.name}</option>
                                ))}
                            </select>
                        </div>

                        <button onClick={generateAd} className={`button w-full py-3 rounded-lg flex items-center justify-center ${loading ? 'opacity-50 cursor-not-allowed' : ''}`} disabled={loading || numVariations < 1 || numVariations > 5}>
                            <span id="generateText" className={loading ? 'hidden' : ''}>Generate Ads</span>
                            {loading && <LoadingSpinner />}
                        </button>
                    </div>

                    {/* Output Display */}
                    <div className="relative">
                        {adVariations ? (
                            <div className="space-y-6">
                                {adVariations.map((ad, index) => (
                                    <AdVariationCard key={ad.id} ad={ad} index={index} />
                                ))}
                            </div>
                        ) : (
                            <div className="card rounded-2xl p-6 h-full flex items-center justify-center border-2">
                                <p className="text-gray-500 text-center">Your personalized ad variations will appear here.</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Error Message Box */}
                {error && (
                    <div className="mt-6 bg-red-900 bg-opacity-30 border-2 border-red-700 rounded-lg p-4 text-red-300">
                        <h3 className="font-bold">Error</h3>
                        <p className="text-sm mt-1">{error}</p>
                    </div>
                )}
            </div>
            {/* REMOVED: No longer need the modal-based VideoPlayer */}
        </div>
    );
};

export default App;