import type { Metadata } from 'next';
import { Faq } from '@/components/public/Faq';
import { PricingGrid } from '@/components/public/PricingCard';
import { Section, SectionHead } from '@/components/public/Section';
import { Reveal } from '@/components/motion/Reveal';

export const metadata: Metadata = {
  title: 'Pricing',
  description:
    'Iron Miles coaching plans: Foundation, Event Ready and Full Transform. Personalised programming, strength and check-ins with a real coach.',
};

const PRICING_FAQ = [
  {
    q: 'Why is there an application instead of a buy button?',
    a: 'Because coaching only works when it is a fit. We would rather turn someone away than take a monthly payment for a plan that was never going to suit them. Nothing is charged until we have both agreed to start.',
  },
  {
    q: 'Which plan is right for me?',
    a: 'Foundation builds the base. Event Ready is for a race on the calendar. Full Transform adds a weekly call and day-to-day contact. Not sure? Say so when you apply and we will work it out together.',
  },
  {
    q: 'Can I pause instead of cancelling?',
    a: 'Yes. Injury, a work stretch, a new baby — tell your coach and they pause your coaching; your programme and history stay exactly where you left them.',
  },
  {
    q: 'Can I change plan later?',
    a: 'Yes. Start where you actually are, and tell your coach when you want to step up or down.',
  },
];

export default function PricingPage() {
  return (
    <>
      <Section className="pt-[clamp(56px,8vw,96px)]">
        <SectionHead
          eyebrow="Pricing"
          title="Three ways in."
          lead="Monthly, no long lock-in. Start where you are and step up when you are ready."
          align="center"
        />
        <div className="mt-14">
          <Reveal>
            <PricingGrid />
          </Reveal>
        </div>
      </Section>

      <Section tone="raised">
        <div className="grid gap-14 lg:grid-cols-[0.7fr_1fr] lg:gap-20">
          <SectionHead eyebrow="Billing" title="The fine print, plainly." />
          <Reveal>
            <Faq items={PRICING_FAQ} />
          </Reveal>
        </div>
      </Section>
    </>
  );
}
