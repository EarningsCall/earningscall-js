import { getCompany } from '../index';

describe('integration', () => {
  test('fetch real company data from demo API', async () => {
    // Use real API endpoint instead of mocks
    const company = await getCompany({ symbol: 'AAPL' });

    // Basic company info validation
    expect(company.name).toContain('Apple');
    expect(company.companyInfo.exchange).toBe('NASDAQ');
    expect(company.companyInfo.symbol).toBe('AAPL');

    // Fetch events
    const events = await company.events();
    expect(events.length).toBeGreaterThan(0);
    expect(events[0]).toHaveProperty('year');
    expect(events[0]).toHaveProperty('quarter');
    expect(events[0]).toHaveProperty('conferenceDate');

    const transcript = await company.getBasicTranscript({
      year: 2024,
      quarter: 1,
    });

    expect(transcript).toBeDefined();
    expect(transcript?.event.year).toBe(2024);
    expect(transcript?.event.quarter).toBe(1);
    expect(transcript?.text).toBeTruthy();
    expect(transcript?.text).toContain('Apple');
  }, 10_000); // Increase timeout since we're making real API calls

  test('fetch non-demo company data from demo API', async () => {
    expect(async () => {
      await getCompany({ symbol: 'NVDA' });
    }).rejects.toThrow(
      '"NVDA" requires an API Key for access. To get your API Key, see: https://earningscall.biz/api-pricing',
    );
  });

  test('fetch speaker groups', async () => {
    const company = await getCompany({ symbol: 'AAPL' });
    const speakerGroups = await company.getSpeakerGroups({
      year: 2024,
      quarter: 1,
    });
    expect(speakerGroups).toBeDefined();
    expect(speakerGroups?.speakers.length).toBeGreaterThan(10);
    const timCook = speakerGroups?.speakers.find(
      (speaker) => speaker.speakerInfo?.name === 'Tim Cook',
    );
    expect(timCook?.speakerInfo?.title).toBe('CEO');
    expect(timCook?.speaker).toMatch(/^spk\d+$/);
    expect(timCook?.text).toBeTruthy();
  });

  test('fetch word level timestamps', async () => {
    const company = await getCompany({ symbol: 'AAPL' });
    const transcript = await company.getWordLevelTimestamps({
      year: 2024,
      quarter: 1,
    });
    expect(transcript).toBeDefined();
    expect(transcript?.speakers.length).toBeGreaterThan(0);
    expect(transcript?.speakers[0].words.length).toBeGreaterThan(0);
    expect(transcript?.speakers[0].startTimes.length).toBeGreaterThan(0);
    expect(transcript?.speakers[0].speaker).toMatch(/^spk\d+$/);
    expect(transcript?.speakers[0].words).toContain('Apple');
    expect(transcript?.speakers[0].startTimes.length).toBe(
      transcript?.speakers[0].words.length,
    );
  });

  test('fetch questions and answers transcript', async () => {
    const company = await getCompany({ symbol: 'AAPL' });
    const transcript = await company.getQuestionAndAnswerTranscript({
      year: 2024,
      quarter: 1,
    });
    expect(transcript).toBeDefined();
    expect(transcript?.preparedRemarks.length).toBeGreaterThan(0);
    expect(transcript?.questionsAndAnswers.length).toBeGreaterThan(0);
    expect(transcript?.preparedRemarks).toContain('Apple');
    expect(transcript?.questionsAndAnswers).toContain('question');
  });
});
