# Device previews and Bulgarian market coverage

Choose a model above the phone. The preview changes the screen size, corners, camera cutout, side buttons, status indicators and space reserved for system navigation. **Rotate** keeps the app upright and moves the hardware with the screen. Pick **Custom** for a plain rectangle with your own dimensions.

![The Focus sketch on iPhone 16 Pro, Galaxy S23 and Galaxy A05s](phones.png)

This comparison combines three renders of the same SwiftUI example. In Studio, choose [Compare devices](workspace.md) to view two or three sizes side by side. Switching from an iPhone to a Galaxy changes the frame and available space while the source stays in SwiftUI. The S23 uses a centered circular camera and a three-button One UI navigation bar. The A05s uses a teardrop camera cutout.

## What the catalog covers

The December 2026 catalog includes 151 screen profiles across 11 brands. That covers 148 phones, two additional screen configurations for the Galaxy Z Fold6 and Fold7, and one iPad mini. A separate custom size is available. The list is grouped by manufacturer.

The public sources reviewed for 2024–2026 cover individual Bulgarian retailers, operators or brands. They do not establish an exhaustive national ranking by model. The following selections informed the catalog.

| Period | What the source reports | Included examples |
| --- | --- | --- |
| 2024 | [Yettel’s annual figures reported by 24 Chasa](https://www.24chasa.bg/biznes/article/19825051) identify popular brands. [A1’s December range](https://newscenter.a1.bg/praznicni-otstpki-do-400-leva-pri-pokupka-na-smartfon-ot-a1-prez-dekemvri) identifies models available locally. | iPhone 13 and 16, Motorola Edge 50 Neo, Redmi Note 13 Pro, HONOR 200 and 200 Pro, Huawei Pura 70 Pro, Galaxy S24 FE |
| May 2025 | [Yettel’s online bestseller selection](https://www.yettel.bg/bg/news/nay-prodavanite-smartfoni-na-yettel-s-otstpki-do-200-lv-do-kraya-na-may) | iPhone 15, Redmi Note 14 Pro, Infinix Note 40 Pro, CMF Phone 1 5G |
| May 2026 | [Yettel’s online bestseller selection](https://www.yettel.bg/bg/news/nay-prodavanite-smartfoni-i-aksesoari-v-onlayn-magazina-na-yettel-sa-s-otstpki-do-120-evro) | Redmi Note 15 Pro+ 5G, Galaxy A57 5G, HONOR Magic8 Lite 5G |
| January–November 2026 | [Ozone.bg’s annual review](https://www.ozone.bg/blog/blog-naj-prodavani-igri-i-tehnika-2026/) names the leading smartphone by online orders at that retailer. | iPhone 17 Pro |
| Longer-term coverage | [Yettel’s ten-year sales leaders](https://www.yettel.bg/bg/news/yettel-e-prodal-nad-10-miliona-telefona-za-25-godini) include budget devices still useful for testing. | Redmi 13, Galaxy A05s, Galaxy A20e |

Other profiles broaden layout coverage, including smaller displays, large screens, foldables and phones with varied camera cutouts. Their inclusion carries no sales claim.

## How to read the dimensions

The size below the screen is the full logical display in CSS pixels. Fit zoom changes the scale on your monitor while the logical size stays fixed. The app has less space after approximate status, camera and navigation insets. Web previews reserve the same insets. With **Custom**, the web viewport gets the entire requested rectangle. Emulator frames and imported screenshots use the image dimensions and bypass the synthetic hardware.

Apple profiles follow [point sizes and simulator measurements](https://flexdger.com/blog/iphone-points-vs-pixels). Android profiles use representative logical sizes based on [viewport examples](https://getbreakpoints.com/devices) or estimated from the display aspect ratio and a common logical width. Android display scaling and resolution preferences can change these values. See [Android’s guidance on screen densities](https://developer.android.com/training/multiscreen/screendensities).

For example, the [Galaxy S23 panel](https://www.samsung.com/ph/smartphones/galaxy-s/galaxy-s23-phantom-black-128gb-sm-s911bzkbphl/) is 1080 × 2340 physical pixels. At 3× scale it gives the 360 × 780 preview. Its aperture is based on [Samsung’s front-camera measurements](https://www.samsung.com/ae/support/mobile-devices/s23-series-camera-size/). The iPhone 16 Pro uses 402 × 874 points, with 62 at the top and 34 at the bottom in portrait.

The hardware artwork, button placement, insets, fonts and navigation bars are approximations. The time, signal and battery indicators are decorative. The preview does not reproduce an operating system, touch behavior, browser chrome, keyboard, pixel density or the mechanics of folding. Verify important layouts and interactions on a real device or the platform simulator.
