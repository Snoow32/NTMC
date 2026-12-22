const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");

const fs = require("node:fs/promises");
const path = require("node:path");

// ==========================================
// CONFIGURAÇÃO DOS MAPAS
// ==========================================

const mapas = [
  "Erangel",
  "Taego",
  "Deston",
  "Rondo",
  "Vikendi",
  "Paramo",
];

// Pasta maps na raiz do projeto.
const pastaMapas = path.join(__dirname, "..", "maps");

// Evita execuções simultâneas no mesmo canal.
const canaisEmUso = new Set();

// ==========================================
// FORMATAÇÃO COM FUNDO CINZA
// ==========================================

function bloco(texto) {
  return "```\n" + texto + "\n```";
}

module.exports = {
  data: new SlashCommandBuilder()

    .setName("maps_gen_ntmc")

    .setDescription(
      "Envia os mapas do PUBG do NTMC Clan no canal atual.",
    )

    // ==========================================
    // SOMENTE ADMINISTRADORES
    // ==========================================

    .setDefaultMemberPermissions(
      PermissionFlagsBits.Administrator,
    ),

  async execute(interaction) {
    const canal = interaction.channel;

    // ==========================================
    // RESPOSTA PRIVADA
    // ==========================================

    await interaction.deferReply({
      flags: MessageFlags.Ephemeral,
    });

    // ==========================================
    // VERIFICA SE O CANAL ACEITA MENSAGENS
    // ==========================================

    if (!canal?.isTextBased() || typeof canal.send !== "function") {
      return interaction.editReply({
        content:
          "❌ Não é possível enviar mensagens neste canal.",
      });
    }

    // ==========================================
    // EVITA ENVIOS DUPLICADOS
    // ==========================================

    if (canaisEmUso.has(canal.id)) {
      return interaction.editReply({
        content:
          "⏳ Os mapas já estão sendo enviados neste canal.",
      });
    }

    canaisEmUso.add(canal.id);

    let enviados = 0;

    try {
      // ==========================================
      // VERIFICA E CARREGA TODOS OS MAPAS
      // ==========================================

      const mensagens = [];

      for (const mapa of mapas) {
        const nomeArquivo = `${mapa}_NTMC.jpg`;

        const caminhoArquivo = path.join(
          pastaMapas,
          nomeArquivo,
        );

        let arquivo;

        try {
          arquivo = await fs.readFile(caminhoArquivo);

        } catch (error) {
          console.error(
            `Erro ao carregar ${nomeArquivo}:`,
            error,
          );

          return interaction.editReply({
            content:
              `❌ Não foi possível carregar o arquivo ` +
              `\`maps/${nomeArquivo}\`.\n` +
              `Nenhuma mensagem foi enviada.`,
          });
        }

        // Verifica se o arquivo está vazio
        // ou ultrapassa o limite de upload.

        if (
          arquivo.length === 0 ||
          arquivo.length > interaction.attachmentSizeLimit
        ) {
          return interaction.editReply({
            content:
              `❌ O arquivo \`${nomeArquivo}\` está vazio ` +
              `ou excede o limite de upload.`,
          });
        }

        mensagens.push({
          content: bloco(mapa),

          files: [
            {
              attachment: arquivo,
              name: nomeArquivo,
            },
          ],
        });
      }

      // ==========================================
      // ENVIA O TÍTULO PRINCIPAL
      // ==========================================

      await canal.send({
        content: bloco(
          "MAPAS DO PUBG - 2026 - NTMC CLAN",
        ),
      });

      // ==========================================
      // ENVIA OS MAPAS NA ORDEM DEFINIDA
      // ==========================================

      for (const mensagem of mensagens) {
        await canal.send(mensagem);

        enviados++;
      }

      // ==========================================
      // CONFIRMAÇÃO PRIVADA
      // ==========================================

      return interaction.editReply({
        content:
          "✅ Todos os mapas foram enviados com sucesso!",
      });

    } catch (error) {
      console.error(
        "Erro no /maps_gen_ntmc:",
        error,
      );

      return interaction.editReply({
        content:
          `❌ Erro ao enviar os mapas.\n` +
          `📌 Mapas enviados: ${enviados}/${mapas.length}\n` +
          `Verifique as permissões de enviar mensagens ` +
          `e anexar arquivos.`,
      });

    } finally {
      // Libera o canal para uma nova execução.
      canaisEmUso.delete(canal.id);
    }
  },
};