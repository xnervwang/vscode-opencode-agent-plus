# Connecting a Model Provider

You can choose a model from any provider you've connected in OpenCode. For Amazon Bedrock, you can also set an AWS profile and Region or store an API key in OpenCode Agent Plus.

## Connect a Provider from the Chat Tab

In a chat tab, open the model list under the message box and choose Connect a provider…, or run `OpenCode Agent Plus: Connect a Model Provider`. This opens OpenCode's sign-in command, `opencode auth login`, in a VS Code terminal, where you choose a provider and enter its credentials. In OpenCode 2, the Amazon Bedrock entry accepts an AWS profile or a Bedrock API key.

In a Remote-SSH window, the terminal runs on the remote machine. OpenCode saves the credentials there.

Close the terminal to restart OpenCode and reload the model list in each chat tab. If turns are still running, you see "OpenCode will restart for the new provider when the turns running in this window have ended." A notification then tells you whether sign-in connected a provider, saved new credentials for one already connected, or saved nothing.

## Amazon Bedrock

OpenCode connects to Bedrock through the AWS credential chain. Bedrock models appear under the `amazon-bedrock` provider, with IDs such as `amazon-bedrock/us.xai.grok-4.7`.

OpenCode 2 counts Bedrock as connected without testing credentials if the environment OpenCode starts with contains `AWS_PROFILE`, `AWS_ACCESS_KEY_ID`, `AWS_WEB_IDENTITY_TOKEN_FILE`, `AWS_CONTAINER_CREDENTIALS_RELATIVE_URI` or `AWS_CONTAINER_CREDENTIALS_FULL_URI`. It then lists its entire built-in Bedrock catalog, which can include models your account and Region cannot call. The extension passes the AWS profile name from `opencodeAgentPlus.bedrock.profile` as `AWS_PROFILE`.

### Through OpenCode Agent Plus Settings

In the VS Code Settings editor, set your AWS profile and Region under User (Remote in a Remote-SSH window), or use the Command Palette to store a Bedrock API key. OpenCode Agent Plus passes only the values you set, so OpenCode uses its own configuration or environment for any setting you leave empty.

| OpenCode Agent Plus setting or command | Environment variable OpenCode receives |
| --- | --- |
| `opencodeAgentPlus.bedrock.profile` | `AWS_PROFILE` |
| `opencodeAgentPlus.bedrock.region` | `AWS_REGION` |
| `OpenCode Agent Plus: Set Amazon Bedrock API Key` | `AWS_BEARER_TOKEN_BEDROCK` |

OpenCode Agent Plus keeps the API key in VS Code's secret storage on your local computer. In a Remote-SSH window, the extension runs on the remote machine, reads the key from VS Code, and passes it to OpenCode as `AWS_BEARER_TOKEN_BEDROCK`.

To remove it, run `OpenCode Agent Plus: Clear Amazon Bedrock API Key`. Changing the profile, Region or stored key [restarts OpenCode](install-opencode.md#settings-that-restart-opencode), so let a running turn finish first.

### Through OpenCode's Own Configuration

To use an AWS profile, add the example for your OpenCode version to `~/.config/opencode/opencode.json`, with your profile name in place of `<profile>` and your Region in place of `us-east-1` if it differs.

OpenCode 2:

```json
{
  "providers": {
    "amazon-bedrock": {
      "settings": {
        "profile": "<profile>",
        "region": "us-east-1"
      }
    }
  }
}
```

OpenCode 1:

```json
{
  "provider": {
    "amazon-bedrock": {
      "options": {
        "profile": "<profile>",
        "region": "us-east-1"
      }
    }
  }
}
```

You can also use the environment VS Code starts with. Set the variables for your credentials, then reload the window:

- AWS profile and Region: `AWS_PROFILE` and `AWS_REGION`
- Bedrock API key: `AWS_BEARER_TOKEN_BEDROCK`
- AWS access keys: `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`

## Other Model Providers

With OpenCode 1 or 2, run `opencode auth login` on the machine where OpenCode runs to sign in to your provider and save its credentials. Follow [OpenCode's provider documentation](https://opencode.ai/docs/providers/) for provider-specific setup. The extension's profile, Region and API key settings apply only to Amazon Bedrock.

## Environment Variables for OpenCode

Use `opencodeAgentPlus.opencode.environment` in User or Remote settings to add environment variables to the OpenCode process the extension starts. For example, set it to `{ "OPENAI_BASE_URL": "https://…" }`. You cannot set it in Workspace settings. Changing it [restarts OpenCode](install-opencode.md#settings-that-restart-opencode).

If you set `AWS_PROFILE`, `AWS_REGION` or `AWS_BEARER_TOKEN_BEDROCK` here, a value from the [Bedrock settings or the stored API key](#through-opencode-agent-plus-settings) replaces it.

Permission rules that you set in `OPENCODE_CONFIG_CONTENT` here replace the extension's rules. See [When tools run without asking](permissions-and-questions.md#when-tools-run-without-asking).

## Checking the Connection

Run `OpenCode Agent Plus: Test OpenCode Connection` from the Command Palette. It reports counts from OpenCode's model list, for example: "OpenCode 2.4.1 is connected: 120 models, 40 of them on Amazon Bedrock." For the model names, open the [model list](models.md#choosing-a-model) under the message box in any conversation.

The test reads the model list that OpenCode Agent Plus saves on the machine when you open a conversation in any VS Code window. Until then, the test reports `OpenCode <version> is installed. Its models show up once you open a conversation.` If the list has no Bedrock models, you see the warning `OpenCode <version> lists N models, none on Amazon Bedrock.`

Unlike OpenCode 1, which lists only providers it can sign in to, OpenCode 2 lists Bedrock models even if your credentials do not work. If Bedrock refuses your credentials, the error appears when you send your first message to a Bedrock model. Run the test again to see `Amazon Bedrock refused the credentials: <error>`. Both the warning and the error have a How to fix button that lists the two ways to set up [Amazon Bedrock](#amazon-bedrock) credentials.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `opencodeAgentPlus.bedrock.profile` | Empty | The AWS profile for Amazon Bedrock, passed to OpenCode as `AWS_PROFILE`. Set it in User or Remote settings. A change restarts OpenCode. |
| `opencodeAgentPlus.bedrock.region` | Empty | The AWS Region for Amazon Bedrock, passed to OpenCode as `AWS_REGION`. Set it in User or Remote settings. A change restarts OpenCode. |
| `opencodeAgentPlus.opencode.environment` | Empty | Environment variables for the OpenCode process the extension starts, such as `{ "OPENAI_BASE_URL": "https://…" }`. The Bedrock settings and the stored key take precedence over `AWS_PROFILE`, `AWS_REGION` and `AWS_BEARER_TOKEN_BEDROCK` set here. Set it in User or Remote settings. A change restarts OpenCode. |

## See Also

- [Models, modes and effort](models.md), including [OpenCode's free models](models.md#opencodes-free-models)
- [Remote-SSH](remote-ssh.md)
