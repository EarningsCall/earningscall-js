import { getTranscript } from './api';

describe('api', () => {
  test('getTranscript with wrong bad quarter parameter throws 400 error', async () => {
    // Mock API response for 400 error
    const mockResponse = {
      ok: false,
      status: 400,
      headers: new Headers(),
    };
    global.fetch = jest.fn().mockResolvedValue(mockResponse);
    await expect(getTranscript('NASDAQ', 'ABC', 2022, 10, 1)).rejects.toThrow(
      'Bad request',
    );
  });

  test('getTranscript throws unexpected http 500 internal server error', async () => {
    const mockResponse = {
      ok: false,
      status: 999,
      headers: new Headers(),
    };
    global.fetch = jest.fn().mockResolvedValue(mockResponse);
    await expect(getTranscript('NASDAQ', 'ABC', 2022, 1, 1)).rejects.toThrow(
      'HTTP error status: 999',
    );
  });

  test('validate user agent headers on HTTP request', async () => {
    const mockResponse = {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: jest.fn().mockResolvedValue({}),
    };
    global.fetch = jest.fn().mockResolvedValue(mockResponse);
    const result = await getTranscript('NASDAQ', 'ABC', 2022, 1, 1);
    expect(result).toEqual({});
    expect(global.fetch).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-API-Version-Schema': 'v4',
          'X-EarningsCall-Version': expect.stringMatching(/^\d+\.\d+\.\d+$/),
          'User-Agent': expect.stringContaining('EarningsCallJavaScript/'),
        }),
      }),
    );
  });

  const mockTranscript = (transcript: unknown) => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: jest.fn().mockResolvedValue(transcript),
    });
  };

  test('getTranscript keeps speaker ids as strings, with names in speaker_name_map_v2', async () => {
    mockTranscript({
      level: 2,
      speakers: [
        { speaker: { id: 'spk03', name: 'Operator' }, text: 'a' },
        { speaker: { id: 'spk15', name: 'Jo Smith', title: 'CEO' }, text: 'b' },
        { speaker: { id: 'spk16' }, text: 'c' },
        { speaker: { id: 'spk03', name: 'Operator' }, text: 'd' },
      ],
    });
    expect(await getTranscript('NASDAQ', 'ABC', 2022, 1, 2)).toEqual({
      level: 2,
      speakers: [
        { speaker: 'spk03', text: 'a' },
        { speaker: 'spk15', text: 'b' },
        { speaker: 'spk16', text: 'c' },
        { speaker: 'spk03', text: 'd' },
      ],
      // No entry for spk16: nobody has been matched to that voice.
      speaker_name_map_v2: {
        spk03: { name: 'Operator', title: null },
        spk15: { name: 'Jo Smith', title: 'CEO' },
      },
    });
  });

  test('getTranscript gives null for a call with no questions and answers', async () => {
    mockTranscript({ level: 4, prepared_remarks: 'Hello' });
    expect(await getTranscript('NASDAQ', 'ABC', 2022, 1, 4)).toEqual({
      level: 4,
      prepared_remarks: 'Hello',
      questions_and_answers: null,
    });
  });

  test('EARNINGSCALL_API_BASE overrides the address', async () => {
    mockTranscript({});
    process.env.EARNINGSCALL_API_BASE = 'https://api.example.com';
    try {
      await jest.isolateModulesAsync(async () => {
        const api = await import('./api');
        await api.getTranscript('NASDAQ', 'ABC', 2022, 1, 1);
      });
    } finally {
      delete process.env.EARNINGSCALL_API_BASE;
    }
    const url = (global.fetch as jest.Mock).mock.calls[0][0];
    expect(url.origin).toBe('https://api.example.com');
  });
});
