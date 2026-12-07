import type { Metadata } from "next";
import Link from "next/link";
import { BRAND } from "@/lib/constants";
import { IconArrowRight } from "@/components/Icons";

export const metadata: Metadata = {
  title: "關於兜笑了",
  description: "從第一台縫紉機與花一整天車出的第一個圍兜開始，認識創作者粒沙與兜笑了 All Smiling 的故事。",
};

const CHAPTERS = [
  {
    no: "CHAPTER 01",
    title: "一直都在的畫畫女孩",
    paragraphs: [
      "長大以後，我更深刻地發現，原來我還是那個喜歡畫畫的女孩。小時候的我很喜歡畫圖，那時只是單純地喜歡，從沒想過有一天，這份喜歡會成為生活的一部分。",
      "長大後，我做過不同領域的工作，繞了一圈，回到自己所學的幼教專業，成為幼兒園老師。感情也是，和國小就認識的初戀走過許多年，最後成為彼此的伴侶。後來，我也成為了一個媽媽。",
      "一路走來，從女孩變成女人，身分和生活不斷改變，才慢慢發現，那個喜歡畫畫、喜歡創作的女孩，一直都還是我。",
    ],
  },
  {
    no: "CHAPTER 02",
    title: "第一台縫紉機與那條圍兜",
    paragraphs: [
      "而兜笑了的開始，其實很生活。我的第一台縫紉機，是阿姨送給我的。還記得第一次踩著縫紉機做東西，為了車出一個圍兜，我整整花了一天。外婆和媽媽看著我忙了一整天，忍不住笑我怎麼做個圍兜也要這麼久，卻也不斷為我拍拍手！",
      "當我把親手做的圍兜戴在兒子脖子上，看見他開心的模樣，那一刻，我也跟著笑了。原來，自己喜歡的事情，不只能帶給自己快樂，也能讓身邊的人開心。",
    ],
  },
  {
    no: "CHAPTER 03",
    title: "積沙成塔的粒沙工作室",
    paragraphs: [
      "從一個小小的房間開始，我慢慢研究、畫圖、製作，一點一點累積自己的作品。很幸運，這一路有家人、老公和公婆的支持，讓我能放心嘗試、做自己喜歡的事。後來，朋友們也給了我鼓勵與勇氣，推著我往前走，讓兜笑了終於有了屬於自己的工作室，一步一步走到了今天。",
      "「粒沙」取自積沙成塔。對我來說，每一次嘗試、每一件作品，都是一點一點的累積。從原創插畫、可愛手作，到文創與客製小物，我希望讓更多人看見我的創作，也讓這些可愛的作品走進大家的生活。",
    ],
  },
];

export default function AboutPage() {
  return (
    <article className="mx-auto max-w-3xl px-5 py-14 sm:px-8 sm:py-24">
      <header className="border-b border-[var(--line-soft)] pb-10 space-y-5">
        <div className="text-[10px] tracking-[0.26em] text-[var(--accent-camel)] uppercase">
          ABOUT · STORY
        </div>
        <h1 className="font-editorial text-2xl leading-[1.7] tracking-[0.1em] text-[var(--ink-main)] sm:text-3xl">
          「{BRAND.heroQuote}」
        </h1>
        <p className="text-xs tracking-[0.14em] text-[var(--ink-muted)]">
          {BRAND.nameZh} {BRAND.nameEn} ／ 創作者 {BRAND.creator}
        </p>
      </header>

      <div className="mt-14 space-y-16">
        {CHAPTERS.map((chapter) => (
          <section key={chapter.no} className="space-y-5">
            <div className="text-[10px] tracking-[0.24em] text-[var(--accent-camel)] uppercase">
              {chapter.no}
            </div>
            <h2 className="font-editorial text-xl tracking-[0.1em] text-[var(--ink-main)]">
              {chapter.title}
            </h2>
            <div className="space-y-5 text-sm leading-[2.1] text-[var(--ink-main)]/90">
              {chapter.paragraphs.map((text, idx) => (
                <p key={idx}>{text}</p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <footer className="mt-16 border-t border-[var(--line-soft)] pt-10 space-y-6">
        <p className="font-editorial text-base leading-[2.05] tracking-[0.08em] text-[var(--ink-main)]">
          很高興，你來到了兜笑了。
          <br />
          我是兜笑了的創作者，也想成為把快樂寄到你手上的那個人。
          <br />
          謝謝每一位支持兜笑了的你！願你天天開心，天天兜笑著！
        </p>
        <Link
          href="/shop"
          className="inline-flex items-center gap-2 rounded-full border border-[var(--ink-main)] bg-[var(--accent-butter)] px-6 py-2.5 text-xs tracking-[0.14em] text-[var(--ink-main)] transition hover:bg-[var(--ink-main)] hover:text-[var(--bg-canvas)]"
        >
          <span>逛逛工作室作品</span>
          <IconArrowRight className="h-3.5 w-3.5" />
        </Link>
      </footer>
    </article>
  );
}
