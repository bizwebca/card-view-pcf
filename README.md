# Card View PCF

A free PCF control that shows any Dataverse view in a model-driven app as a card board, card grid, list or timeline.

By [BizWeb Design](https://www.bizweb.ca). Developed by Hassan Kazemi.

## Features

- Works with any table and any system or personal view. With no settings, the board groups by Status Reason. Users can switch to any other Choice, Yes/No or Status column from the toolbar.
- Drag a card to another column to save the new value. If Dataverse rejects it, the card goes back and the error is shown. The same change is available from the card menu and the keyboard.
- Status changes follow the transitions allowed on the table, and every change can be undone except delete.
- Search, field conditions, quick filters (mine, high priority, overdue, due in 30 days, unassigned) and saved filters.
- Summary tiles for record count, total amount, overdue, due in 30 days, high priority and mine. In a main view they count every record, including those not loaded yet.
- Cards show the owner, priority, amount, due date, and marks for recent and stale records. The stripe can follow the column, priority or due date.
- A side panel to preview a record, edit its fields and read or add notes.
- Create, assign, set due date, clone and delete from a card, or change many cards together. Records that fail are listed with the reason and can be tried again.
- If someone else changed a record first, your change is not saved over theirs.
- Light and dark theme, three card sizes, a phone layout, keyboard shortcuts and screen reader labels.

## Install

1. In [make.powerapps.com](https://make.powerapps.com), go to **Solutions**, select **Import solution** and choose `CardViewPCF_managed.zip`.
2. Open the table, view or subgrid where you want the board, add the **Card View PCF** component, and publish.

Card View PCF installs next to earlier card controls from BizWeb Design and does not replace them.

## Settings

All settings are optional. Column settings take logical names.

| Setting | Default | What it does |
|---|---|---|
| Group by column | `statuscode` | Choice, Status, Yes/No or Lookup column that makes the board columns. `stageid` shows business process flow stages, read-only |
| Title column | Primary name | Card title |
| Secondary column | First lookup in the view | Line under the title |
| Record ID column | None | A number or reference, such as `ticketnumber` |
| Detail columns | Up to six from the view | Shown when a card is expanded |
| Owner column | `ownerid` | Person on the card |
| Due date column | Found in the view | Due and overdue warnings, and the timeline |
| Priority column | Found in the view | Priority badge |
| High priority values | High, Urgent, Critical and similar | Choice values that count as high |
| Amount column | First currency column in the view | Shown on cards and totalled |
| Column order, Hidden columns | From Dataverse | Choice values or labels, separated by commas |
| Column colors, Priority colors | From Dataverse | Example: `1=#2563eb,2=#d97706` |
| Card color | Board column | What the stripe shows |
| Card color column | None | Text column that holds a hex color |
| Default sort | From the view | Example: `modifiedon desc` |
| Manual order column | None | Decimal column that lets users drag cards into any order |
| Default layout, Card size, Theme | Board, Comfortable, Auto | Starting choices |
| Records to load | 100 | From 10 to 250 at a time |
| Stale after days | 30 | `0` turns it off |
| Summary tiles | All that fit the table | Any of `total,value,overdue,soon,high,mine` |
| Quick actions | `preview,quickEdit,assign` | Buttons shown on hover |
| Allow create, edit, delete, clone, bulk actions | Yes | Dataverse permissions still apply |
| JSON configuration | None | The same settings as JSON, to reuse on several views |

Set an optional column to `none` to turn it off.

## Known limits

- Some tables, such as Case and Opportunity, need a specific closing action and can reject a direct status change.
- In a subgrid, totals cover only the loaded records when the full count cannot be confirmed. The same happens above 50,000 records.
- Choices that allow several values cannot make board columns.
- Lookup columns show the first records of the related table, plus any value found on loaded cards.
- A user's layout, filters and column choices are kept in that browser.
- English only for now. The text is in one resource file, ready for translation.
- Model-driven apps only.

## Build from source

Requires Node.js 22.18 or later and the .NET SDK.

```powershell
npm install
npm test
npm run build
dotnet build solution/CardViewPCFSolution.cdsproj -c Release -p:SolutionPackageType=Both
```

The managed and unmanaged solutions are written to `solution/bin/Release`.

## License

Free to install and use, including at work. You may not sell or republish it. See [LICENSE](LICENSE).

Copyright (c) 2026 BizWeb Design Inc. All rights reserved.

Drag and drop uses [dnd kit](https://github.com/clauderic/dnd-kit). Its notice is in `CardViewPCF/css/CardViewPCF.css`.
