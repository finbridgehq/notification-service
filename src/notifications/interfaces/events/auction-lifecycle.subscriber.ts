import type { SendNotificationCommand } from '../../domain/model/commands/send-notification.command';
import type { NormalizedIntegrationEvent } from '../acl/integration-event-envelope.normalizer';
import {
  AUCTION_LIFECYCLE_TOPIC,
  AuctionPublishedContract,
  AuctionRejectedContract,
  PartitionAddedContract,
} from '../acl/upstream-contracts/investment-events.contract';
import { NotificationEventSubscriber } from './notification-event.subscriber';
import { SendNotificationCommandFromInvestmentEventAssembler } from './transform/send-notification-command-from-investment-event.assembler';

/**
 * @author LiquiLabs
 * @summary `investment.auction-lifecycle.v1` → avisos a la Mype sobre su factura y la
 * «inversión realizada» al inversionista (PartitionAdded).
 *
 * PartitionAdded trae el investorId desde vankoo-investment-service#29; los eventos
 * anteriores no lo traen y se ignoran. El resto de eventos de inversionistas
 * (AuctionFullyFunded, Expired, Cancelled, Closed) no se notifican: no dicen a quién.
 */
export class AuctionLifecycleSubscriber extends NotificationEventSubscriber {
  readonly topic = AUCTION_LIFECYCLE_TOPIC;

  protected toCommand(
    event: NormalizedIntegrationEvent,
  ): SendNotificationCommand | null {
    if (
      event.eventType !== 'AuctionRejected' &&
      event.eventType !== 'AuctionPublished' &&
      event.eventType !== 'PartitionAdded'
    ) {
      return this.ignore(event);
    }
    if (!this.requireV1(event, event.eventType)) return null;

    if (event.eventType === 'PartitionAdded') {
      const partition = this.parse(
        PartitionAddedContract,
        event.data,
        event.eventType,
      );
      if (!partition?.investorId || !event.eventId || !event.aggregateId) {
        return partition ? this.ignore(event) : null;
      }
      return SendNotificationCommandFromInvestmentEventAssembler.toCommandFromPartitionAdded(
        event.eventId,
        event.aggregateId,
        partition.investorId,
        partition,
      );
    }

    if (event.eventType === 'AuctionRejected') {
      const rejected = this.parse(
        AuctionRejectedContract,
        event.data,
        event.eventType,
      );
      return rejected
        ? SendNotificationCommandFromInvestmentEventAssembler.toCommandFromAuctionRejected(
            event.eventId,
            rejected,
          )
        : null;
    }
    const published = this.parse(
      AuctionPublishedContract,
      event.data,
      event.eventType,
    );
    return published
      ? SendNotificationCommandFromInvestmentEventAssembler.toCommandFromAuctionPublished(
          event.eventId,
          published,
        )
      : null;
  }
}
