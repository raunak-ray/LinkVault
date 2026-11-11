import { Test, TestingModule } from '@nestjs/testing';
import { getQueueToken } from '@nestjs/bullmq';
import { Queue } from 'bullmq';

import { MetadataProcessor } from './metadata.processor';
import { MetadataProducerService } from './metadata-producer.service';
import { MetadataFetcherService } from './metadata-fetcher.service';
import { MetadataExtractorService } from './metadata-extractor.service';
import { MetadataService } from './metadata.service';
import {
  METADATA_JOB,
  METADATA_JOB_OPTIONS,
  METADATA_QUEUE,
} from './constants';

describe('Metadata On-Demand Worker Lifecycle', () => {
  let processor: MetadataProcessor;
  let producer: MetadataProducerService;
  let mockQueue: jest.Mocked<Partial<Queue>>;
  let mockWorker: {
    pause: jest.Mock;
    resume: jest.Mock;
    isPaused: jest.Mock;
  };

  beforeEach(async () => {
    mockWorker = {
      pause: jest.fn().mockResolvedValue(undefined),
      resume: jest.fn().mockResolvedValue(undefined),
      isPaused: jest.fn().mockReturnValue(true),
    };

    mockQueue = {
      add: jest.fn().mockResolvedValue({ id: 'job-1' } as any),
      getJobCounts: jest.fn().mockResolvedValue({
        waiting: 0,
        active: 0,
        delayed: 0,
        completed: 0,
        failed: 0,
        paused: 0,
      } as any),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MetadataProcessor,
        MetadataProducerService,
        {
          provide: getQueueToken(METADATA_QUEUE),
          useValue: mockQueue,
        },
        {
          provide: MetadataFetcherService,
          useValue: {
            fetchHtml: jest.fn(),
            fallbackFavicon: jest.fn(),
          },
        },
        {
          provide: MetadataExtractorService,
          useValue: {
            extract: jest.fn(),
          },
        },
        {
          provide: MetadataService,
          useValue: {
            saveSuccess: jest.fn(),
            saveFailure: jest.fn(),
          },
        },
      ],
    }).compile();

    processor = module.get<MetadataProcessor>(MetadataProcessor);
    producer = module.get<MetadataProducerService>(MetadataProducerService);

    // Mock worker property on WorkerHost
    Object.defineProperty(processor, 'worker', {
      get: () => mockWorker,
      configurable: true,
    });
  });

  describe('onApplicationBootstrap', () => {
    it('should pause worker on startup when queue has 0 pending jobs', async () => {
      (mockQueue.getJobCounts as jest.Mock).mockResolvedValue({
        waiting: 0,
        active: 0,
        delayed: 0,
      });

      await processor.onApplicationBootstrap();

      expect(mockWorker.pause).toHaveBeenCalledTimes(1);
    });

    it('should not pause worker on startup when queue has pending jobs', async () => {
      (mockQueue.getJobCounts as jest.Mock).mockResolvedValue({
        waiting: 2,
        active: 0,
        delayed: 0,
      });

      await processor.onApplicationBootstrap();

      expect(mockWorker.pause).not.toHaveBeenCalled();
    });
  });

  describe('onDrained', () => {
    it('should pause worker when drained and all counts are 0', async () => {
      (mockQueue.getJobCounts as jest.Mock).mockResolvedValue({
        waiting: 0,
        active: 0,
        delayed: 0,
      });

      await processor.onDrained();

      expect(mockWorker.pause).toHaveBeenCalledTimes(1);
    });

    it('should not pause worker when drained but delayed jobs exist', async () => {
      (mockQueue.getJobCounts as jest.Mock).mockResolvedValue({
        waiting: 0,
        active: 0,
        delayed: 1,
      });

      await processor.onDrained();

      expect(mockWorker.pause).not.toHaveBeenCalled();
    });
  });

  describe('resumeWorker', () => {
    it('should resume worker when it is paused', async () => {
      mockWorker.isPaused.mockReturnValue(true);

      await processor.resumeWorker();

      expect(mockWorker.resume).toHaveBeenCalledTimes(1);
    });

    it('should do nothing when worker is already unpaused', async () => {
      mockWorker.isPaused.mockReturnValue(false);

      await processor.resumeWorker();

      expect(mockWorker.resume).not.toHaveBeenCalled();
    });
  });

  describe('MetadataProducerService.enqueueExtraction', () => {
    it('should add job to queue and resume worker', async () => {
      const resumeSpy = jest
        .spyOn(processor, 'resumeWorker')
        .mockResolvedValue();

      await producer.enqueueExtraction({
        linkId: 'link-123',
        url: 'https://example.com',
      });

      expect(mockQueue.add).toHaveBeenCalledWith(
        METADATA_JOB,
        { linkId: 'link-123', url: 'https://example.com' },
        METADATA_JOB_OPTIONS,
      );
      expect(resumeSpy).toHaveBeenCalledTimes(1);
    });
  });
});
