# Unit Card Maker

A Windows app for making Medieval II: Total War cards from screenshots:

- **Info cards**: the large framed card you see when you right-click a unit (191 x 280)
- **Unit cards**: the card in the unit bar, with a transparent background (191 x 280, or 48 x 64 like the base game)

## Starting the app

Double-click `dist\Unit Card Maker.exe` in this folder. There is nothing to install. It takes a few seconds to open,
because the file unpacks itself first.

- **For a shortcut on your desktop**, right-click the `.exe` and choose **Send to > Desktop (create shortcut)**.
  Don't pin the running app to the taskbar: that pin points to a temporary folder.
- **If Windows shows a SmartScreen warning**, click **More info > Run anyway**. The app is not signed.
- **If there is no `dist` folder**, for example after cloning, make the app first. This needs [Node.js 24](https://nodejs.org):

  ```
  npm install
  npm run build
  ```

## Using it

1. Drop a screenshot on the window, paste one with Ctrl+V, or click **Open picture**.
2. Drag to move and scroll to zoom. The bright part is your card.
3. Click **Auto tone** to match the brightness and contrast of the base game's cards, or use the sliders.
4. For an info card, choose a border: the game's frame, a plain border in any colour and thickness, both, or none.
   Black bars and dark edges are optional.
5. For a unit card, remove the background with **Smart cut** (see below).
6. Choose your mod's `data` folder, the faction and the unit, and click **Save to mod**.

### Cutting out a soldier for a unit card

1. Zoom in on the soldier first, then choose **Smart cut** and draw a loose line all the way around them.
2. Is something missing, such as a weapon or a leg? Draw a line over it. This only ever adds.
3. Is there too much, such as another soldier? Hold Shift and draw over it. This only ever takes away.
4. Use **Erase** and **Restore** for the last details, and **Soft edges** for a smoother border.

A soldier who stands apart, in colours unlike the ground, needs the fewest lines. **Wand** suits even backgrounds such as
sky: click a colour, then move the tolerance until it looks right.

| Card | Saved as |
| --- | --- |
| Info card | `data/ui/unit_info/<faction>/<unit>_info.tga` |
| Unit card | `data/ui/units/<faction>/#<unit>.tga` |

The unit name is the `dictionary` name from `export_descr_unit.txt`. Some mods have both a `merc` and a `mercs`
folder for mercenaries; save the card in both if you are not sure which one is used.

When a card already exists, the app asks before replacing it and keeps a copy. **Backups** opens the folder with old cards.
**Save project** keeps all settings and the cut-out, so you can change a card later. The project refers to the
screenshot by its place on your computer, so keep that file.

| Key | Action |
| --- | --- |
| Arrow keys | Move 1 card pixel (10 with Shift) |
| + and - | Zoom a little |
| Ctrl+Z, Ctrl+Y | Undo, redo |
| Ctrl+O, Ctrl+V | Open or paste a picture |
| Ctrl+S | Save to mod |
| M, S, W, E, R | Move, smart cut, wand, erase, restore (unit cards) |
| [ and ] | Smaller or larger brush |
| Double-click a slider's name | Reset that slider |

## Development

Needs Node.js 24.

```
npm install
node node_modules/electron/install.js   (only when Electron does not start)
npm start           start the app
npm test            tests of the card engine and of saving
npm run test:app    checks the real app; the windows open by themselves for a few seconds
npm run build       make "dist/Unit Card Maker.exe"
```

`src/core` draws the cards and has no UI, `src/ui` is the page, and `src/main.js` does all disk access.
The resize, gamma and contrast formulas are the same as ImageMagick's. The tests rebuild four finished cards of the
[JLMP submod](https://github.com/rubenvanw/JLMPs-Vanilla-Kingdoms-Unit-Submod) from their screenshots and compare
every pixel; they need that repository next to this one, its screenshots and ImageMagick.

To check a built app, run `node e2e/run.js --exe "dist/Unit Card Maker.exe"`.
