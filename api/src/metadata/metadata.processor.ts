import { Job, Queue } from 'bullmq';
import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import {
  InjectQueue,
  OnWorkerEvent,
  Processor,
  WorkerHost,
} from '@nestjs/bullmq';

import {
  METADATA_DRAIN_DELAY,
  METADATA_QUEUE,
  METADATA_STALLED_INTERVAL,
  METADATA_WORKER_CONCURRENCY,
} from './constants';
import { MetadataJobData } from './interfaces/metadata-job.interface';
import {
  MetadataFetcherService,
  NonHtmlResponseError,
} from './metadata-fetcher.service';
import { MetadataExtractorService } from './metadata-extractor.service';
import { MetadataService } from './metadata.service';

@Injectable()
@Processor(
  { name: METADATA_QUEUE },
  {
    concurrency: METADATA_WORKER_CONCURRENCY,
    drainDelay: METADATA_DRAIN_DELAY,
    stalledInterval: METADATA_STALLED_INTERVAL,
    skipStalledCheck: true,
  },
)
export class MetadataProcessor
  extends WorkerHost
  implements OnApplicationBootstrap
{
  private readonly logger = new Logger(MetadataProcessor.name);

  constructor(
    @InjectQueue(METADATA_QUEUE)
    private readonly queue: Queue<MetadataJobData>,
    private readonly fetcher: MetadataFetcherService,
    private readonly extractor: MetadataExtractorService,
    private readonly metadataService: MetadataService,
  ) {
    super();
  }

  async onApplicationBootstrap() {
    try {
      const counts = await this.queue.getJobCounts(
        'waiting',
        'active',
        'delayed',
      );
      if (counts.waiting === 0 && counts.active === 0 && counts.delayed === 0) {
        this.logger.log(
          'Queue has no pending jobs on startup; pausing worker to eliminate idle Redis polling.',
        );
        await this.worker.pause();
      } else {
        this.logger.log(
          `Queue has pending jobs on startup (${counts.waiting} waiting, ${counts.active} active, ${counts.delayed} delayed); worker active.`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Failed to inspect queue on startup: ${(error as Error).message}. Worker remains in default state.`,
      );
    }
  }

  async resumeWorker(): Promise<void> {
    if (this.worker.isPaused()) {
      this.logger.log('New job enqueued; resuming metadata worker.');
      await this.worker.resume();
    }
  }

  @OnWorkerEvent('drained')
  async onDrained() {
    try {
      const counts = await this.queue.getJobCounts(
        'waiting',
        'active',
        'delayed',
      );
      if (counts.waiting === 0 && counts.active === 0 && counts.delayed === 0) {
        this.logger.log(
          'Metadata queue drained with no remaining jobs; pausing worker to prevent Redis polling.',
        );
        await this.worker.pause();
      }
    } catch (error) {
      this.logger.warn(
        `Failed to inspect queue on drained: ${(error as Error).message}`,
      );
    }
  }

  async process(job: Job<MetadataJobData>): Promise<void> {
    const { linkId, url } = job.data;
    const maxAttempts = job.opts.attempts ?? 1;

    let parsedUrl: URL;
    try {
      parsedUrl = new URL(url);
    } catch {
      // Not retriable — no point burning the remaining attempts
      await this.metadataService.saveFailure(linkId, `Invalid URL: ${url}`);
      return;
    }

    try {
      // Run the page fetch and the favicon-of-last-resort resolution
      // in parallel; the fallback is only used when the page itself
      // declares no usable favicon.
      const [html, fallbackFavicon] = await Promise.all([
        this.fetcher.fetchHtml(parsedUrl.href),
        Promise.resolve(this.fetcher.fallbackFavicon(parsedUrl.href)),
      ]);

      const metadata = this.extractor.extract(html, parsedUrl.href);

      if (!metadata.favicon && fallbackFavicon) {
        metadata.favicon = fallbackFavicon;
      }

      await this.metadataService.saveSuccess(linkId, metadata);
    } catch (error) {
      const message =
        error instanceof NonHtmlResponseError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Unknown metadata extraction error';

      const isLastAttempt = job.attemptsMade + 1 >= maxAttempts;

      if (isLastAttempt || error instanceof NonHtmlResponseError) {
        await this.metadataService.saveFailure(linkId, message);
        return;
      }

      throw error;
    }
  }

  @OnWorkerEvent('active')
  onActive(job: Job<MetadataJobData>) {
    this.logger.log(
      `Job ${job.id} active (attempt ${job.attemptsMade + 1}/${job.opts.attempts}): link ${job.data.linkId} ${job.data.url}`,
    );
  }

  @OnWorkerEvent('completed')
  onCompleted(job: Job<MetadataJobData>) {
    this.logger.log(`Job ${job.id} completed: link ${job.data.linkId}`);
  }

  @OnWorkerEvent('failed')
  onFailed(job: Job<MetadataJobData>, error: Error) {
    this.logger.error(
      `Job ${job.id} failed (attempt ${job.attemptsMade}/${job.opts.attempts}): link ${job.data.linkId} ${job.data.url} — ${error.message}`,
    );
  }

  @OnWorkerEvent('error')
  onError(error: Error) {
    this.logger.error(`Worker error: ${error.message}`, error.stack);
  }

  @OnWorkerEvent('stalled')
  onStalled(job: Job<MetadataJobData>) {
    this.logger.warn(`Job ${job.id} stalled: link ${job.data.linkId}`);
  }
}
