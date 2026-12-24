import { expect, test } from "@playwright/test";
import ar from "../messages/ar.json" with { type: "json" };
import en from "../messages/en.json" with { type: "json" };
import { createAgency, createClient, runLocalJob, signUp, uniqueEmail } from "./helpers";

const password = "Passw0rd!x";

for (const [locale, m] of [["en", en], ["ar", ar]] as const)
  test(`a sales plan asks once for what the project lacks, then the sales team makes it (${locale})`, async ({ page }) => {
    test.setTimeout(120_000);
    await signUp(page, { name: "Inputs Owner", email: uniqueEmail("inputs"), password });
    await page.waitForURL(/\/en\/app\/new-agency$/);
    const agencyId = await createAgency(page, { name: "Inputs Agency" });
    const project = (await createClient(page, agencyId, "Nile Software")).replace("/en/", `/${locale}/`);
    const open = async (type: string) => {
      await page.goto(project);
      await page.getByTestId("run-open").click();
      await page.getByTestId(`run-type-option-${type}`).click();
    };
    const questions = page.getByTestId("run-inputs").locator('[data-testid^="profile-row-"]');

    // A custom brief asks for nothing. A sales plan asks for six things, and does not start without them.
    await open("custom");
    await expect(page.getByTestId("run-inputs")).toHaveCount(0);
    await page.getByTestId("run-type-option-sales_plan").click();
    await expect(questions).toHaveCount(6);
    await page.getByTestId("run-start-submit").click();
    await expect(page.getByTestId("profile-error-target")).toHaveText(m.runs.start.inputs.required);
    await expect(page.getByTestId("profile-error-currency")).toHaveText(m.runs.start.inputs.choose);
    await expect(page.getByTestId("profile-field-plan_period")).toBeFocused();

    await page.getByTestId("profile-field-plan_period").selectOption("3_months");
    await page.getByTestId("profile-measure-target").selectOption("customers");
    await page.getByTestId("profile-field-target").fill("20");
    await page.getByTestId("profile-field-budget").fill("50000");
    await page.getByTestId("profile-field-currency").selectOption("SAR");
    await expect(page.getByTestId("profile-currency-budget")).toHaveValue("SAR");
    await page.getByTestId("profile-field-sales_cycle").fill("6 weeks");
    await page.getByTestId("profile-skip-sales_process").click();
    await page.getByTestId("run-start-submit").click();
    await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);

    // The Sales Manager, alone, briefs the planner and the two who joined from the team.
    expect(runLocalJob("run", page.url().split("/").pop()!)).toBe("done");
    await page.reload();
    for (const key of ["brief:sales", "spec:sales_planner", "spec:b2b_sales", "spec:crm_automation", "spec:commercial"])
      await expect(page.getByTestId(`flow-node-${key}`)).toHaveAttribute("data-status", "completed");
    await expect(page.getByTestId("flow-node-spec:sales_planner")).toContainText(m.runs.agents.sales_planner);
    await expect(page.getByTestId("flow-node-consolidate")).toContainText(m.runs.agents.sales_manager);

    // Next time only the unknown one is shown, still marked, and nothing has to be typed.
    await open("business_development");
    await expect(questions).toHaveCount(1);
    await expect(page.getByTestId("profile-field-sales_process")).toBeDisabled();
    await page.getByTestId("run-start-submit").click();
    await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
    expect(runLocalJob("run", page.url().split("/").pop()!)).toBe("done");
    await page.reload();
    await expect(page.getByTestId("flow-node-brief:bizdev")).toContainText(m.runs.agents.bizdev_manager);
    // That manager has nobody to brief and writes the partner plan itself.
    await expect(page.getByTestId("flow-node-combine:bizdev")).toHaveAttribute("data-status", "completed");
    await expect(page.getByTestId("flow-node-spec:partnerships")).toHaveCount(0);
    await expect(page.getByTestId("flow-node-consolidate")).toContainText(m.runs.agents.commercial_director);

    // A go-to-market strategy asks how the project sells, and says which playbook that means.
    await open("go_to_market");
    await expect(questions).toHaveCount(2);
    await expect(page.getByTestId("run-playbook")).toHaveCount(0);
    await page.getByTestId("profile-field-business_model").selectOption("marketplace");
    await expect(page.getByTestId("run-playbook")).toHaveText(m.runs.start.playbook.hybrid);
    await page.getByTestId("profile-field-business_model").selectOption("d2c");
    await expect(page.getByTestId("run-playbook")).toHaveText(m.runs.start.playbook.b2c);
    await page.getByTestId("run-type-option-sales_plan").click();
    await expect(page.getByTestId("run-playbook")).toHaveCount(0);
    await page.getByTestId("run-type-option-go_to_market").click();
    await page.getByTestId("run-start-submit").click();
    await page.waitForURL(/\/runs\/[0-9a-f-]{36}$/);
    expect(runLocalJob("run", page.url().split("/").pop()!)).toBe("done");
    await page.reload();
    for (const key of ["spec:paid_media", "spec:content_social", "spec:seo", "spec:cro"])
      await expect(page.getByTestId(`flow-node-${key}`)).toHaveAttribute("data-status", "completed");
    await expect(page.getByTestId("flow-node-spec:b2b_sales")).toHaveCount(0);

    // The answers are in the profile.
    await page.goto(`${project}?tab=profile`);
    await expect(page.getByTestId("profile-field-sales_cycle")).toHaveValue("6 weeks");
    await expect(page.getByTestId("profile-field-budget")).toHaveValue("50000");
  });
