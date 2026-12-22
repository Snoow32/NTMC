const {
  Events,
  AuditLogEvent,
  EmbedBuilder,
} = require("discord.js");

const {
  getGuildConfig,
} = require("../database/configManager");

const {
  agendarExclusaoLog,
} = require(
  "../utils/auditLogUtils",
);

// ==================================================
// CORTA TEXTOS GRANDES
// ==================================================

function cortar(
  texto,
  limite = 1000,
) {
  const valor =
    String(texto ?? "");

  if (
    valor.length <= limite
  ) {
    return valor;
  }

  return (
    valor.slice(
      0,
      limite - 3,
    ) + "..."
  );
}

// ==================================================
// MENÇÕES
// ==================================================

function mencionarUsuario(id) {
  return id
    ? `<@${id}>`
    : "Desconhecido";
}

function mencionarCanal(id) {
  return id
    ? `<#${id}>`
    : "Desconhecido";
}

function mencionarCargo(id) {
  return id
    ? `<@&${id}>`
    : "Desconhecido";
}

// ==================================================
// PEGA UMA ALTERAÇÃO DO AUDIT LOG
// ==================================================

function obterMudanca(
  changes,
  key,
) {
  return (
    changes?.find(
      (change) =>
        change.key === key,
    ) ?? null
  );
}

// ==================================================
// NOME DO ALVO
// ==================================================

function nomePeloChanges(
  changes,
) {
  const mudanca =
    obterMudanca(
      changes,
      "name",
    );

  return (
    mudanca?.new ??
    mudanca?.old ??
    null
  );
}

function nomeDoAlvo(
  target,
  targetId,
  changes,
) {
  return (
    target?.name ??
    target?.username ??
    target?.tag ??
    nomePeloChanges(
      changes,
    ) ??
    targetId ??
    "Desconhecido"
  );
}

// ==================================================
// TIPOS DE CANAL
// ==================================================

function tipoCanal(tipo) {
  const tipos = {
    0: "Canal de texto",

    2: "Canal de voz",

    4: "Categoria",

    5: "Canal de anúncios",

    13: "Canal de palco",

    15: "Fórum",

    16: "Canal de mídia",
  };

  return (
    tipos[tipo] ??
    `Tipo ${
      tipo ??
      "desconhecido"
    }`
  );
}

// ==================================================
// NOMES AMIGÁVEIS DAS ALTERAÇÕES
// ==================================================

function rotuloMudanca(key) {
  const rotulos = {
    name:
      "Nome",

    description:
      "Descrição",

    topic:
      "Tópico",

    type:
      "Tipo",

    position:
      "Posição",

    bitrate:
      "Bitrate",

    user_limit:
      "Limite de usuários",

    rate_limit_per_user:
      "Modo lento",

    nsfw:
      "NSFW",

    color:
      "Cor",

    hoist:
      "Exibir separadamente",

    mentionable:
      "Mencionável",

    permissions:
      "Permissões",

    verification_level:
      "Nível de verificação",

    default_message_notifications:
      "Notificações padrão",

    explicit_content_filter:
      "Filtro de conteúdo explícito",

    afk_channel_id:
      "Canal AFK",

    afk_timeout:
      "Tempo AFK",

    system_channel_id:
      "Canal do sistema",

    rules_channel_id:
      "Canal de regras",

    public_updates_channel_id:
      "Canal de atualizações",

    preferred_locale:
      "Idioma preferido",

    premium_progress_bar_enabled:
      "Barra de boosts",

    icon_hash:
      "Ícone",

    banner_hash:
      "Banner",

    splash_hash:
      "Splash",

    owner_id:
      "Proprietário",
  };

  return (
    rotulos[key] ??
    key
  );
}

// ==================================================
// FORMATA VALORES ANTIGO / NOVO
// ==================================================

function formatarValor(
  key,
  valor,
) {
  if (
    valor === null ||
    valor === undefined ||
    valor === ""
  ) {
    return "Nenhum";
  }

  // ==========================================
  // BOOLEAN
  // ==========================================

  if (
    typeof valor ===
    "boolean"
  ) {
    return valor
      ? "Ativado"
      : "Desativado";
  }

  // ==========================================
  // PERMISSÕES
  //
  // Não mostramos o número gigante
  // do bitfield.
  // ==========================================

  if (
    key === "permissions"
  ) {
    return (
      "Permissões alteradas"
    );
  }

  // ==========================================
  // COR
  // ==========================================

  if (
    key === "color" &&
    typeof valor ===
      "number"
  ) {
    return (
      "#" +
      valor
        .toString(16)
        .padStart(
          6,
          "0",
        )
        .toUpperCase()
    );
  }

  // ==========================================
  // IDS DE CANAIS
  // ==========================================

  if (
    key ===
      "afk_channel_id" ||
    key ===
      "system_channel_id" ||
    key ===
      "rules_channel_id" ||
    key ===
      "public_updates_channel_id"
  ) {
    return mencionarCanal(
      valor,
    );
  }

  // ==========================================
  // DONO
  // ==========================================

  if (
    key === "owner_id"
  ) {
    return mencionarUsuario(
      valor,
    );
  }

  // ==========================================
  // TIPO DE CANAL
  // ==========================================

  if (key === "type") {
    return tipoCanal(
      valor,
    );
  }

  // ==========================================
  // ARRAYS
  // ==========================================

  if (
    Array.isArray(valor)
  ) {
    if (
      valor.length === 0
    ) {
      return "Nenhum";
    }

    return cortar(
      valor
        .map(
          (item) => {
            if (
              item?.id
            ) {
              return item.name
                ? `${item.name} (${item.id})`
                : item.id;
            }

            return String(
              item,
            );
          },
        )
        .join(", "),

      700,
    );
  }

  // ==========================================
  // OBJETOS
  // ==========================================

  if (
    typeof valor ===
    "object"
  ) {
    try {
      return cortar(
        JSON.stringify(
          valor,
        ),

        700,
      );
    } catch {
      return (
        "Valor complexo alterado"
      );
    }
  }

  return cortar(
    String(valor),
    700,
  );
}

// ==================================================
// MONTA LISTA DE ALTERAÇÕES
// ==================================================

function formatarAlteracoes(
  changes,
) {
  if (
    !Array.isArray(
      changes,
    ) ||
    changes.length === 0
  ) {
    return (
      "Nenhum detalhe adicional informado pelo Discord."
    );
  }

  // ==========================================
  // $add E $remove SÃO TRATADOS
  // SEPARADAMENTE NOS CARGOS.
  // ==========================================

  const ignoradas =
    new Set([
      "$add",
      "$remove",
    ]);

  const linhas =
    changes

      .filter(
        (change) =>
          !ignoradas.has(
            change.key,
          ),
      )

      .slice(
        0,
        12,
      )

      .map(
        (change) => {
          const rotulo =
            rotuloMudanca(
              change.key,
            );

          const antigo =
            formatarValor(
              change.key,
              change.old,
            );

          const novo =
            formatarValor(
              change.key,
              change.new,
            );

          return (
            `**${rotulo}:** ` +
            `${antigo} → ${novo}`
          );
        },
      );

  if (
    linhas.length === 0
  ) {
    return (
      "Nenhum detalhe adicional informado pelo Discord."
    );
  }

  return cortar(
    linhas.join("\n"),
    3500,
  );
}

// ==================================================
// IDENTIFICA MODERADOR DOS COMANDOS DO BOT
//
// Nossos /ban e /kick salvam:
//
// motivo | Moderador: Snoow
//
// Então, mesmo que o Audit Log diga que
// quem executou foi o BOT, conseguimos
// mostrar quem pediu a ação.
// ==================================================

function separarMotivoEAutor(
  executor,
  reason,
  clientUserId,
) {
  const padrao =
    /^(.*?)\s*\|\s*Moderador:\s*(.+)$/i;

  const match =
    typeof reason ===
    "string"
      ? reason.match(
          padrao,
        )
      : null;

  if (
    executor?.id ===
      clientUserId &&
    match
  ) {
    return {
      responsavel:
        `${match[2]} (via bot)`,

      motivo:
        match[1]
          ?.trim() ||
        "Não informado",
    };
  }

  return {
    responsavel:
      executor
        ? `${executor}`
        : "Desconhecido",

    motivo:
      reason ||
      "Não informado",
  };
}

// ==================================================
// FORMATA CARGOS
// ==================================================

function formatarCargos(
  lista,
) {
  if (
    !Array.isArray(
      lista,
    ) ||
    lista.length === 0
  ) {
    return "Nenhum";
  }

  return cortar(
    lista
      .map(
        (cargo) => {
          if (
            cargo?.id
          ) {
            return (
              `${mencionarCargo(
                cargo.id,
              )}` +
              (
                cargo.name
                  ? ` (${cargo.name})`
                  : ""
              )
            );
          }

          return String(
            cargo,
          );
        },
      )
      .join("\n"),

    1000,
  );
}

// ==================================================
// EVENTO
// ==================================================

module.exports = {
  name:
    Events
      .GuildAuditLogEntryCreate,

  once: false,

  async execute(
    auditLogEntry,
    guild,
  ) {
    // ==========================================
    // CONFIG DO /AUDIT
    // ==========================================

    const config =
      await getGuildConfig(
        guild.id,
      );

    if (
      !config.auditLog
        ?.active ||
      !config.auditLog
        ?.channelId
    ) {
      return;
    }

    // ==========================================
    // CANAL DE LOGS
    // ==========================================

    const logChannel =
      guild.channels
        .cache
        .get(
          config.auditLog
            .channelId,
        );

    if (!logChannel) {
      return;
    }

    // ==========================================
    // DADOS DA ENTRADA
    // ==========================================

    const {
      action,

      executor,

      target,

      targetId,

      changes,

      reason,

      extra,
    } = auditLogEntry;

    if (!executor) {
      return;
    }

    // ==========================================
    // NÃO DUPLICAR LOGS
    //
    // Estes já são tratados pelo seu
    // guildAuditLogEntryCreate.js principal.
    //
    // MessageDelete individual também já é
    // tratado pelo messageDelete.js.
    // ==========================================

    const ignorar =
      new Set([
        AuditLogEvent
          .MemberUpdate,

        AuditLogEvent
          .MemberMove,

        AuditLogEvent
          .MemberDisconnect,

        AuditLogEvent
          .MessageDelete,
      ]);

    if (
      ignorar.has(
        action,
      )
    ) {
      return;
    }

    // ==========================================
    // ENVIA EMBED
    // ==========================================

    const enviar =
      async (embed) => {
        try {
          const mensagem =
            await logChannel.send(
              {
                embeds: [
                  embed,
                ],
              },
            );

          // ====================================
          // TEMPO CONFIGURADO NO /AUDIT
          // ====================================

          agendarExclusaoLog(
            mensagem,
            config.auditLog
              ?.deleteAfter,
          );
          
        } catch (error) {
          console.error(
            "Erro ao enviar log de auditoria:",
            error,
          );
        }
      };

    // ==========================================
    // EMBED BASE
    // ==========================================

    const criarEmbed =
      (
        titulo,
        cor,
      ) =>
        new EmbedBuilder()

          .setTitle(
            titulo,
          )

          .setColor(
            cor,
          )

          .setTimestamp()

          .setFooter({
            text:
              `Audit Log • ${auditLogEntry.id}`,
          });

    // ==================================================
    // KICK
    // ==================================================

    if (
      action ===
      AuditLogEvent.MemberKick
    ) {
      const dados =
        separarMotivoEAutor(
          executor,

          reason,

          guild.client
            .user.id,
        );

      const embed =
        criarEmbed(
          "👢 Membro Expulso",
          "#ff9f43",
        )

          .setDescription(
            `**Membro:** ${mencionarUsuario(
              targetId,
            )}\n` +

              `**Responsável:** ${dados.responsavel}\n` +

              `**Motivo:** ${cortar(
                dados.motivo,
                900,
              )}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // BAN
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MemberBanAdd
    ) {
      const dados =
        separarMotivoEAutor(
          executor,

          reason,

          guild.client
            .user.id,
        );

      const embed =
        criarEmbed(
          "🔨 Membro Banido",
          "#ff3b30",
        )

          .setDescription(
            `**Membro:** ${mencionarUsuario(
              targetId,
            )}\n` +

              `**Responsável:** ${dados.responsavel}\n` +

              `**Motivo:** ${cortar(
                dados.motivo,
                900,
              )}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // DESBANIMENTO
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MemberBanRemove
    ) {
      const embed =
        criarEmbed(
          "🔓 Membro Desbanido",
          "#4cd964",
        )

          .setDescription(
            `**Membro:** ${mencionarUsuario(
              targetId,
            )}\n` +

              `**Responsável:** ${executor}\n` +

              `**Motivo:** ${cortar(
                reason ||
                  "Não informado",

                900,
              )}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CANAL / CATEGORIA CRIADO
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .ChannelCreate
    ) {
      const nome =
        nomeDoAlvo(
          target,

          targetId,

          changes,
        );

      const tipo =
        tipoCanal(
          target?.type ??
            obterMudanca(
              changes,
              "type",
            )?.new,
        );

      const embed =
        criarEmbed(
          "➕ Canal/Categoria Criado",
          "#34c759",
        )

          .setDescription(
            `**Nome:** ${cortar(
              nome,
              200,
            )}\n` +

              `**Tipo:** ${tipo}\n` +

              `**ID:** \`${targetId ?? "Desconhecido"}\`\n` +

              `**Responsável:** ${executor}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CANAL / CATEGORIA EXCLUÍDO
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .ChannelDelete
    ) {
      const nome =
        nomeDoAlvo(
          target,

          targetId,

          changes,
        );

      const tipo =
        tipoCanal(
          target?.type ??
            obterMudanca(
              changes,
              "type",
            )?.old,
        );

      const embed =
        criarEmbed(
          "🗑️ Canal/Categoria Excluído",
          "#ff453a",
        )

          .setDescription(
            `**Nome:** ${cortar(
              nome,
              200,
            )}\n` +

              `**Tipo:** ${tipo}\n` +

              `**ID:** \`${targetId ?? "Desconhecido"}\`\n` +

              `**Responsável:** ${executor}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CANAL / CATEGORIA EDITADO
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .ChannelUpdate
    ) {
      const nome =
        nomeDoAlvo(
          target,

          targetId,

          changes,
        );

      const embed =
        criarEmbed(
          "✏️ Canal/Categoria Editado",
          "#5ac8fa",
        )

          .setDescription(
            `**Canal/Categoria:** ${cortar(
              nome,
              200,
            )}\n` +

              `**ID:** \`${targetId ?? "Desconhecido"}\`\n` +

              `**Responsável:** ${executor}\n\n` +

              `${formatarAlteracoes(
                changes,
              )}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CARGO CRIADO
    // ==================================================

    if (
      action ===
      AuditLogEvent.RoleCreate
    ) {
      const nome =
        nomeDoAlvo(
          target,

          targetId,

          changes,
        );

      const embed =
        criarEmbed(
          "➕ Cargo Criado",
          "#34c759",
        )

          .setDescription(
            `**Cargo:** ${cortar(
              nome,
              200,
            )}\n` +

              `**ID:** \`${targetId ?? "Desconhecido"}\`\n` +

              `**Responsável:** ${executor}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CARGO EXCLUÍDO
    // ==================================================

    if (
      action ===
      AuditLogEvent.RoleDelete
    ) {
      const nome =
        nomeDoAlvo(
          target,

          targetId,

          changes,
        );

      const embed =
        criarEmbed(
          "🗑️ Cargo Excluído",
          "#ff453a",
        )

          .setDescription(
            `**Cargo:** ${cortar(
              nome,
              200,
            )}\n` +

              `**ID:** \`${targetId ?? "Desconhecido"}\`\n` +

              `**Responsável:** ${executor}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CARGO EDITADO
    // ==================================================

    if (
      action ===
      AuditLogEvent.RoleUpdate
    ) {
      const nome =
        nomeDoAlvo(
          target,

          targetId,

          changes,
        );

      const embed =
        criarEmbed(
          "🛠️ Cargo Editado",
          "#af52de",
        )

          .setDescription(
            `**Cargo:** ${mencionarCargo(
              targetId,
            )} (${cortar(
              nome,
              150,
            )})\n` +

              `**Responsável:** ${executor}\n\n` +

              `${formatarAlteracoes(
                changes,
              )}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CARGOS ADICIONADOS / REMOVIDOS DE MEMBRO
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MemberRoleUpdate
    ) {
      // Discord usa $add e $remove para
      // alterações desse tipo.

      const adicionados =
        obterMudanca(
          changes,
          "$add",
        )?.new ?? [];

      const removidos =
        obterMudanca(
          changes,
          "$remove",
        )?.new ?? [];

      const partes = [
        `**Membro:** ${mencionarUsuario(
          targetId,
        )}`,

        `**Responsável:** ${executor}`,
      ];

      if (
        adicionados.length >
        0
      ) {
        partes.push(
          `**Cargos adicionados:**\n${formatarCargos(
            adicionados,
          )}`,
        );
      }

      if (
        removidos.length >
        0
      ) {
        partes.push(
          `**Cargos removidos:**\n${formatarCargos(
            removidos,
          )}`,
        );
      }

      if (
        adicionados.length ===
          0 &&
        removidos.length ===
          0
      ) {
        partes.push(
          "**Alteração:** O Discord não informou os cargos alterados.",
        );
      }

      const embed =
        criarEmbed(
          "🎭 Cargos de Membro Alterados",
          "#5856d6",
        )

          .setDescription(
            partes.join(
              "\n\n",
            ),
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // CONFIGURAÇÕES DO SERVIDOR
    // ==================================================

    if (
      action ===
      AuditLogEvent.GuildUpdate
    ) {
      const embed =
        criarEmbed(
          "⚙️ Servidor Modificado",
          "#ffd60a",
        )

          .setDescription(
            `**Responsável:** ${executor}\n\n` +

              `${formatarAlteracoes(
                changes,
              )}`,
          );

      return enviar(
        embed,
      );
    }

    // ==================================================
    // APAGAR VÁRIAS MENSAGENS
    // ==================================================

    if (
      action ===
      AuditLogEvent
        .MessageBulkDelete
    ) {
      const quantidade =
        Number(
          extra?.count ??
            0,
        );

      const channelId =
        extra?.channel?.id ??
        extra?.channelId ??
        extra?.channel_id ??
        null;

      const embed =
        criarEmbed(
          "🧹 Mensagens Apagadas em Massa",
          "#ff9500",
        )

          .setDescription(
            `**Responsável:** ${executor}\n` +

              `**Canal:** ${mencionarCanal(
                channelId,
              )}\n` +

              `**Quantidade:** ${
                Number.isFinite(
                  quantidade,
                )
                  ? quantidade
                  : "Desconhecida"
              }`,
          );

      return enviar(
        embed,
      );
    }
  },
};